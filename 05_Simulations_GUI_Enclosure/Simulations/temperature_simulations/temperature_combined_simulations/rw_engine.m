function O = rw_engine(S, C, A, X, opts)
if nargin < 5, opts = struct(); end
if ~isfield(opts, 'input'), opts.input = 'T'; end
if ~isfield(opts, 'tau'), opts.tau = 0; end
if ~isfield(opts, 'seed'), opts.seed = 1; end
[nF, N] = size(X);
if ~isfield(opts, 'emi_gain'), opts.emi_gain = ones(nF, 1); end
navg = max(1, round(S.fw.avg_frames));
fs = 2^S.adc.bits;  n = S.adc.nsamp;
Tconv = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc;  Tsmp = S.adc.smp_cycles / S.adc.fadc;
tslot = S.timing.TSETTLE + (0:n - 1)' * Tconv + Tsmp;
duty = S.timing.TEXC_OFF / S.timing.TFRAME;
Vx = S.supply.VLDO * (1 + S.supply.LDO_ERR);
R25t = S.probe.R25 .* (1 + S.probe.R25_TOL);  Bt = S.probe.B .* (1 + S.probe.B_TOL);
lRg = log(C.Rg);
rand('state', opts.seed); randn('state', opts.seed);

Z = nan(nF, N);
O = struct('T_med', Z, 'T_true', Z, 'T_probe', Z, 'R_true', Z, 'rng', Z, 'R_meas', Z, 'T_fw', Z, ...
           'T_rep', Z, 'valid', false(nF, N), 'err', Z, 'err_rep', Z, 'flag', zeros(nF, N), ...
           'code', Z, 'bank_fault', false(nF, 1));
O.t = (0:nF - 1)' * S.timing.TFRAME;

if strcmpi(opts.input, 'T'), Tp = X(1, :); else, Tp = nan(1, N); end
if isfield(opts, 'rng0') && ~isempty(opts.rng0)
    rng = opts.rng0(:)' .* ones(1, N);
else
    if strcmpi(opts.input, 'T'), R0 = rw_probe_R(Tp, R25t, Bt, S.probe.C3); else, R0 = X(1, :); end
    rng = double(R0 > S.probe.R_TO_HI);
end
Trep = nan(1, N);
abuf = nan(navg, N);
refbuf = [];
ref_stored = rw_adc('static', A, fs * mean(C.ref_q, 1));
a_tau = 1; if opts.tau > 0, a_tau = 1 - exp(-S.timing.TFRAME / opts.tau); end
Sf = S;

for f = 1:nF
    if strcmpi(opts.input, 'T')
        Tmed = X(f, :);
        if f == 1, Tp = Tmed; else, Tp = Tp + (Tmed - Tp) * a_tau; end
        Ttrue = Tp;  Tprobe = Ttrue;
        if S.probe.SELF_HEAT
            for it = 1:3
                Rt = rw_probe_R(Tprobe, R25t, Bt, S.probe.C3);
                R1 = S.board.R1L(1:N) .* (rng == 0) + S.board.R1H(1:N) .* (rng == 1) + S.mux.RON_EXC;
                I = Vx ./ (R1 + 2 * S.cable.RCAB_M * S.cable.LEN + Rt);
                Tprobe = Ttrue + I.^2 .* Rt * duty ./ S.probe.DELTA;
            end
        end
        Rt = rw_probe_R(Tprobe, R25t, Bt, S.probe.C3);
        Rx = rw_cable_extra(S, Ttrue);
    else
        Tmed = nan(1, N); Ttrue = nan(1, N); Tprobe = nan(1, N);
        Rt = X(f, :);  Rx = S.cable.R_CONTACT * ones(1, N);
    end
    Sf.emi.EMI_DIFF = S.emi.EMI_DIFF * opts.emi_gain(f);
    mc = zeros(1, N); rawsat = false(1, N);
    fseed = S.emi.seed * 100003 + f;
    for k = 1:N
        R1top = (rng(k) == 0) * S.board.R1L(k) + (rng(k) == 1) * S.board.R1H(k) + S.mux.RON_EXC;
        Rloop = Rt(k) + 2 * S.cable.RCAB_M * S.cable.LEN(k) + Rx(k) + 0.004;
        qi = Rloop / (R1top + Rloop);
        dq = interp_dq(C.DQ{rng(k) + 1}, lRg, log(max(Rt(k), 1e-3)));
        tabs = (f - 1) * S.timing.TFRAME + mod(k - 1, 13) * S.timing.TSLOT + tslot;
        vemi = rw_interference(Sf, R1top, Rloop, tabs, fseed);
        u = (qi + dq + vemi / Vx) * fs;
        r = rw_adc('convert', A, u, S.adc.lf_noise_lsb * randn);
        mc(k) = r.total * 2^S.adc.ovs_shift / n;
        rawsat(k) = any(r.codes <= 0 | r.codes >= fs - 1);
    end
    rc = zeros(1, 3);
    for j = 1:3
        r = rw_adc('convert', A, C.ref_q(:, j) * fs, S.adc.lf_noise_lsb * randn);
        rc(j) = r.total * 2^S.adc.ovs_shift / n;
    end
    refbuf = [refbuf; rc];
    if size(refbuf, 1) > S.fw.ref_frames, refbuf(1, :) = []; end
    F = rw_firmware(S, A, mc, mean(refbuf, 1), ref_stored, rng);
    [fl, nxt] = rw_fw_step(S, F, rawsat, rng);
    abuf(:, ~fl.valid) = NaN;
    abuf = [abuf(2:end, :); F.T];
    abuf(end, ~fl.valid) = NaN;
    for k = find(fl.valid), a = abuf(:, k); Trep(k) = mean(a(~isnan(a))); end
    Trep(fl.fault) = NaN;
    O.flag(f, :) = fl.code;
    O.T_med(f, :) = Tmed; O.T_true(f, :) = Ttrue; O.T_probe(f, :) = Tprobe; O.R_true(f, :) = Rt;
    O.rng(f, :) = rng; O.R_meas(f, :) = F.R; O.T_fw(f, :) = F.T; O.T_rep(f, :) = Trep; O.valid(f, :) = fl.valid;
    O.code(f, :) = mc; O.bank_fault(f) = F.bank_fault;
    rng = nxt;
end
O.err = O.T_fw - O.T_true;
O.err_rep = O.T_rep - O.T_true;
end

function dq = interp_dq(D, lRg, lR)
if lR <= lRg(1), dq = D(:, 1); return; end
if lR >= lRg(end), dq = D(:, end); return; end
i = find(lRg <= lR, 1, 'last');
w = (lR - lRg(i)) / (lRg(i + 1) - lRg(i));
dq = (1 - w) * D(:, i) + w * D(:, i + 1);
end
