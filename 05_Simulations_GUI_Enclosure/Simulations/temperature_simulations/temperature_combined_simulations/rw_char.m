function C = rw_char(S)
nR = S.char.nR;
Rg = logspace(log10(S.char.Rmin), log10(S.char.Rmax), nR);
nrun = ceil(nR / 3);
n = S.adc.nsamp;
C.Rg = Rg; C.DQ = {nan(n, nR), nan(n, nR)};
refq = zeros(n, 3); nref = 0; vmin = inf(1, 6);
lenv = S.cable.LEN; if numel(lenv) < 3, lenv = lenv(1) * ones(1, 3); end
fprintf('  characterising the circuit in LTspice: corner %s, profile %s (%d runs, cached)\n', ...
    S.corner, S.profile, 2 * nrun);
for r = 0:1
    for i = 1:nrun
        idx = i + (0:2) * nrun;  idx(idx > nR) = idx(1);
        Rp = Rg(idx);
        L = rw_ltspice(S, Rp, r * ones(1, 3), zeros(1, 3));
        for k = 1:3
            if r == 0, R1 = S.board.R1L(k); else, R1 = S.board.R1H(k); end
            Rloop = Rp(k) + 2 * S.cable.RCAB_M * lenv(k) + 0.004;
            qi = Rloop / (R1 + S.mux.RON_EXC + Rloop);
            C.DQ{r + 1}(:, idx(k)) = L.q(:, k) - qi;
        end
        refq = refq + L.q(:, 4:6); nref = nref + 1;
        vmin = min(vmin, L.vref_min);
        if r == 0 && i == 1, C.example = L; end
    end
end
C.ref_q = refq / nref;
C.vref_min = vmin;
C.tn = C.example.tn - C.example.tn(1, :) + S.timing.TSETTLE + S.adc.smp_cycles / S.adc.fadc;
C.corner = S.corner; C.profile = S.profile;
use = Rg >= 30 & Rg <= 300e3;
Ru = Rg(use);
C.dq_worst = [0 0];
for r = 1:2
    dqm = median(abs(C.DQ{r}(:, use)), 1);
    [worst, iw] = max(dqm);
    if worst > S.char.DQ_MAX
        error(['rw_char: the LTspice ratio differs from the ideal %s divider by %.4f (%.0f mV) at %.0f ohm ' ...
               '(limit %.3f). The testbench, not the circuit, is wrong: delete the cache folder and check ' ...
               'rw_hash.m / rw_ltspice.m and the RNGx / RPx lines in th3_settings.txt.'], ...
               rw_rname(r - 1), worst, 1e3 * worst * S.supply.VLDO, Ru(iw), S.char.DQ_MAX);
    end
    C.dq_worst(r) = worst;
end
qref = S.board.RREF(:)' ./ (S.board.R1Lref(:)' + S.mux.RON_EXC + S.board.RREF(:)');
C.ref_dev = median(C.ref_q, 1) - qref;
if any(abs(C.ref_dev) > S.char.DQ_MAX)
    error('rw_char: reference slots A14/A15/A16 differ from the ideal ratio by %s (limit %.3f).', ...
          mat2str(C.ref_dev, 3), S.char.DQ_MAX);
end
fprintf('  characterisation check OK: worst |dq| R1L %.2f mV, R1H %.2f mV; reference slots %s mV\n', ...
    1e3 * C.dq_worst(1) * S.supply.VLDO, 1e3 * C.dq_worst(2) * S.supply.VLDO, ...
    mat2str(round(1e4 * C.ref_dev * S.supply.VLDO) / 10));
end
