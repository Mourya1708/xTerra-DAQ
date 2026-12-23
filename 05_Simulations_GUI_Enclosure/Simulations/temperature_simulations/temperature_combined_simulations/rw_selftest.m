function ok = rw_selftest(P)
fprintf('\n[SELF-TEST] ideal corner, no noise, 10k B3950 probe\n');
S0 = rw_setup(P, 'ideal', 'none');
C = rw_char(rw_channels(S0, 10e3 * ones(1, 3), 3950));
A = rw_adc('make', S0.adc);
Tg = [-20 25 60 150];
S = rw_channels(S0, 10e3 * ones(1, numel(Tg)), 3950);
O = rw_engine(S, C, A, repmat(Tg, 6, 1), struct('seed', 1));
f = size(O.T_fw, 1);
ok = true;
fprintf('   %7s %5s %9s %8s %11s %11s %9s %8s %7s\n', 'T (C)', 'range', 'V_ADC (V)', 'code', ...
    'R_meas', 'R_true', 'T_fw (C)', 'err (C)', 'R err');
for k = 1:numel(Tg)
    Rerr = O.R_meas(f, k) / O.R_true(f, k) - 1;
    e = O.T_fw(f, k) - O.T_true(f, k);
    vadc = O.code(f, k) / 2^S.adc.bits * S.supply.VLDO;
    good = abs(e) <= P.SELFTEST_LIMIT && abs(Rerr) <= 0.005 && O.valid(f, k);
    ok = ok && good;
    fprintf('   %7.1f %5s %9.4f %8.1f %11.2f %11.2f %9.3f %+8.3f %+6.2f%%  %s\n', Tg(k), ...
        rw_rname(O.rng(f, k)), vadc, O.code(f, k), O.R_meas(f, k), O.R_true(f, k), O.T_fw(f, k), ...
        e, 100 * Rerr, rw_pf(good));
end
if ok
    fprintf('[SELF-TEST] PASS - testbench reads an ideal probe back correctly\n');
else
    fprintf(2, ['[SELF-TEST] FAIL - the testbench cannot read an ideal, noiseless probe. Results would be ' ...
        'meaningless. Delete the cache folder, check th3_settings.txt and th3_rev9.log.\n']);
end
end
