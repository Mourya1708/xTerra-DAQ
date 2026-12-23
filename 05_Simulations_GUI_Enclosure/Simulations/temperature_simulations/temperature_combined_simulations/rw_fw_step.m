function [fl, nxt] = rw_fw_step(S, F, rawsat, rng)
N = numel(F.q);
fl.sat = false(1, N); fl.open = fl.sat; fl.short = fl.sat; fl.open_retry = fl.sat;
fl.short_retry = fl.sat; fl.rerange = fl.sat;
nxt = rng;
R200 = S.probe.R25 .* exp(S.probe.B .* (1 / 473.15 - 1 / 298.15));
Rsh = min(S.fw.R_SHORT_MAX, 0.5 * R200);
for k = 1:N
    q = F.q(k); R = F.R(k);
    if q <= 0 || R < Rsh(k)
        if rng(k) == 0, fl.short(k) = true; else, fl.short_retry(k) = true; nxt(k) = 0; end
    elseif q >= S.fw.Q_OPEN
        if rng(k) == 1, fl.open(k) = true; else, fl.open_retry(k) = true; nxt(k) = 1; end
    elseif rawsat(k)
        fl.sat(k) = true;
    else
        if R > S.probe.R_TO_HI, nxt(k) = 1; elseif R < S.probe.R_TO_LO, nxt(k) = 0; end
        fl.rerange(k) = nxt(k) ~= rng(k);
    end
end
fl.valid = ~(fl.sat | fl.open | fl.short | fl.open_retry | fl.short_retry | fl.rerange);
fl.fault = fl.sat | fl.open | fl.short;
fl.code = zeros(1, N);
fl.code(fl.rerange) = 1; fl.code(fl.open_retry) = 2; fl.code(fl.short_retry) = 3;
fl.code(fl.open) = 4; fl.code(fl.short) = 5; fl.code(fl.sat) = 6;
end
