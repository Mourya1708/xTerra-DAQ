function F = th3_firmware(S, A, mean_code, ref_code, ref_stored, rng, opts)
% th3_firmware  Rev 9 firmware maths for one frame: table, anchor fit, R, temperature, self-heating, flags.
if nargin < 7, opts = struct(); end
ideal = isfield(opts, 'ideal') && opts.ideal;
N = 3;
fs = 2^S.adc.bits;

% 1. per-board linearity table
c  = mean_code;  cr = ref_code;
if ~ideal && S.adc.lin_table
    c  = c  - adc_model('table', A, c);
    cr = cr - adc_model('table', A, cr);
end

% 2. code -> ratio q through the reference anchors
q_ref = S.div.RREF ./ (S.div.RREF + S.fw.R1L_EFF);         % firmware knows only nominal values
fit = S.fw.fit;
switch lower(fit)
    case 'linear',    p = polyfit(cr, q_ref, 1);
    case 'quadratic', p = polyfit(cr, q_ref, 2);
    otherwise,        p = [1 / fs 0];
end
q = polyval(p, c);
F.anchor_resid_lsb = (polyval(p, cr) - q_ref) * fs;
F.ref_drift = (ref_code - ref_stored) ./ ref_stored;
F.bank_fault = any(abs(F.anchor_resid_lsb) > S.fw.ref_resid_max) || any(abs(F.ref_drift) > S.fw.ref_drift_max);

% 3. resistance
R1 = S.fw.R1L_EFF * (rng == 0) + S.fw.R1H_EFF * (rng == 1);
R = R1 .* q ./ (1 - q) - S.fw.RCAB_STORED;
R(q >= 1) = Inf;                                            % node at or above full scale = open

% 4. temperature model
models = S.fw.model;
if isfield(opts, 'model'), models = repmat({opts.model}, 1, N); end
T0 = 298.15;
T = nan(1, N);
R25t = S.probe.R25 .* (1 + S.probe.R25_TOL);  Bt = S.probe.B .* (1 + S.probe.B_TOL);
for k = 1:N
    if ~(R(k) > 0) || ~isfinite(R(k)), continue; end
    switch lower(models{k})
        case 'beta'      % datasheet R25 and B only
            T(k) = 1 / (1 / T0 + log(R(k) / S.probe.R25(k)) / S.probe.B(k)) - 273.15;
        case 'exact'     % the probe's true law (no model error)
            x = log(R(k) / R25t(k));
            T(k) = 1 / (1 / T0 + x / Bt(k) + S.probe.C3 * x^3) - 273.15;
        otherwise        % 'sh3': 3-point Steinhart-Hart calibration of this probe
            co = sh3_coeffs(S, k);
            L = log(R(k));
            T(k) = 1 / (co(1) + co(2) * L + co(3) * L^3) - 273.15;
    end
end

% 5. self-heating correction
F.T_raw = T;
if S.fw.selfheat_correct
    duty = S.timing.TEXC_OFF / S.timing.TFRAME;
    Pw = (S.supply.VLDO * (1 - q) ./ R1).^2 .* R * duty;
    T = T - Pw ./ S.fw.DELTA;
end

% 6. faults
F.open  = ~(T > S.fw.open_T) & ~(R < 0);
F.short = (T > S.fw.short_T) | (R <= 0);
F.saturated = (mean_code >= fs - 1.5) | (mean_code <= 0.5);
F.q = q; F.R = R; F.T = T; F.fit = p;
end

function co = sh3_coeffs(S, k)
% Steinhart-Hart A, B, C from three calibration points of probe k (with thermometer error).
Tc = S.fw.cal_points(:)';
s0 = randn('state'); randn('state', 1000 + k);                %#ok<RAND>
Tref = Tc + S.fw.cal_err * randn(size(Tc));                   % what the reference thermometer said
randn('state', s0);                                           %#ok<RAND>
Rc = probe_true_R(Tc, S.probe.R25(k) * (1 + S.probe.R25_TOL(k)), S.probe.B(k) * (1 + S.probe.B_TOL(k)), S.probe.C3);
L = log(Rc(:));
M = [ones(3, 1) L L.^3];
co = (M \ (1 ./ (Tref(:) + 273.15)))';
end
