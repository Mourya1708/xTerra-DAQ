function F = rw_firmware(S, A, mean_code, ref_code, ref_stored, rng, opts)
if nargin < 7, opts = struct(); end
ideal = isfield(opts, 'ideal') && opts.ideal;
N = numel(mean_code);
fs = 2^S.adc.bits;

c  = mean_code;  cr = ref_code;
if ~ideal && S.adc.lin_table
    c  = c  - rw_adc('table', A, c);
    cr = cr - rw_adc('table', A, cr);
end

q_ref = S.div.RREF ./ (S.div.RREF + S.fw.R1L_EFF);
fit = S.fw.fit;
switch lower(fit)
    case 'linear',    p = polyfit(cr, q_ref, 1);
    case 'quadratic', p = polyfit(cr, q_ref, 2);
    case 'pwl',       p = polyfit(cr, q_ref, 1);
    otherwise,        p = [1 / fs 0];
end
if strcmpi(fit, 'pwl')
    [cs, is] = sort(cr); qs = q_ref(is);
    q = interp1(cs, qs, c, 'linear', 'extrap');
    F.anchor_resid_lsb = zeros(size(cr));
else
    q = polyval(p, c);
    F.anchor_resid_lsb = (polyval(p, cr) - q_ref) * fs;
end
F.ref_drift_lsb = ref_code - ref_stored;
F.bank_fault = any(abs(F.anchor_resid_lsb) > S.fw.ref_resid_max) || any(abs(F.ref_drift_lsb) > S.fw.ref_drift_lsb_max);

R1 = S.fw.R1L_EFF * (rng == 0) + S.fw.R1H_EFF * (rng == 1);
R = R1 .* q ./ (1 - q) - S.fw.RCAB_STORED;
R(q >= 1) = Inf;

models = S.fw.model;
if isfield(opts, 'model'), models = repmat({opts.model}, 1, N); end
T0 = 298.15;
T = nan(1, N);
R25t = S.probe.R25 .* (1 + S.probe.R25_TOL);  Bt = S.probe.B .* (1 + S.probe.B_TOL);
for k = 1:N
    if ~(R(k) > 0) || ~isfinite(R(k)), continue; end
    switch lower(models{k})
        case 'beta'
            T(k) = 1 / (1 / T0 + log(R(k) / S.probe.R25(k)) / S.probe.B(k)) - 273.15;
        case 'exact'
            x = log(R(k) / R25t(k));
            T(k) = 1 / (1 / T0 + x / Bt(k) + S.probe.C3(min(k, end)) * x^3) - 273.15;
        case 'maker'
            co = maker_coeffs(S, k);
            x = log(R(k)) - co(1);
            T(k) = 1 / (1 / T0 + x * co(2) + S.fw.C3_TABLE * x^3) - 273.15;
        otherwise
            co = sh3_coeffs(S, k);
            L = log(R(k));
            T(k) = 1 / (co(1) + co(2) * L + co(3) * L^3) - 273.15;
    end
end

F.T_raw = T;
if S.fw.selfheat_correct
    duty = S.timing.TEXC_OFF / S.timing.TFRAME;
    Pw = (S.supply.VLDO * (1 - q) ./ R1).^2 .* R * duty;
    T = T - Pw ./ S.fw.DELTA;
end

F.q = q; F.R = R; F.T = T; F.fit = p;
end

function co = sh3_coeffs(S, k)
Tc = S.fw.cal_points(:)';
s0 = randn('state'); randn('state', 1000 + k);
Tref = Tc + S.fw.cal_err * randn(size(Tc));
randn('state', s0);
Rc = rw_probe_R(Tc, S.probe.R25(k) * (1 + S.probe.R25_TOL(k)), S.probe.B(k) * (1 + S.probe.B_TOL(k)), S.probe.C3(min(k, end)));
L = log(Rc(:));
M = [ones(3, 1) L L.^3];
co = (M \ (1 ./ (Tref(:) + 273.15)))';
end

function co = maker_coeffs(S, k)
persistent cache
key = sprintf('%.12g_', k, S.probe.R25(k), S.probe.B(k), S.probe.R25_TOL(k), S.probe.B_TOL(k), ...
              S.probe.C3(min(k, end)), S.fw.C3_TABLE, S.fw.cal_err, S.fw.cal_points);
if isempty(cache), cache = containers.Map('KeyType', 'char', 'ValueType', 'any'); end
if isKey(cache, key), co = cache(key); return; end
Tc = S.fw.cal_points(:)';
s0 = randn('state'); randn('state', 1000 + k);
Tref = Tc + S.fw.cal_err * randn(size(Tc));
randn('state', s0);
Rc = rw_probe_R(Tc, S.probe.R25(k) * (1 + S.probe.R25_TOL(k)), S.probe.B(k) * (1 + S.probe.B_TOL(k)), ...
                  S.probe.C3(min(k, end)));
y = 1 ./ (Tref + 273.15) - 1 / 298.15;
L = log(Rc);
c3 = S.fw.C3_TABLE;
fe = @(p) sum(((L - p(1)) * p(2) + c3 * (L - p(1)).^3 - y).^2);
p0 = [log(S.probe.R25(k)), 1 / S.probe.B(k)];
sc = [1, 1e-4];
co = fminsearch(@(z) fe(z .* sc) * 1e10, p0 ./ sc, optimset('TolX', 1e-12, 'TolFun', 1e-14, 'MaxIter', 4000, 'MaxFunEvals', 8000)) .* sc;
cache(key) = co;
end
