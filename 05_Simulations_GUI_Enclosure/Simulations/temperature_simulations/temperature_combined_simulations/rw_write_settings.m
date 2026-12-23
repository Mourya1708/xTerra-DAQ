function rw_write_settings(S, Rp, rng, Rbad, folder)
INP = [1 2 3 14 15 16];
lenv = S.cable.LEN; if numel(lenv) < 3, lenv = lenv(1) * ones(1, 3); end
fn = fullfile(folder, 'th3_settings.txt');
fid = fopen(fn, 'w');
if fid < 0, error('Cannot write %s', fn); end
p = @(name, val) fprintf(fid, '.param %s=%.9g\n', name, val);
fprintf(fid, '* th3_settings.txt - written by MATLAB (rw_write_settings.m) for one LTspice run\n');
fprintf(fid, '* corner %s, noise profile %s\n', S.corner, S.profile);
fprintf(fid, '\n* ---- timing ----\n');
p('TSTART', S.timing.TSTART); p('TSLOT', S.timing.TSLOT); p('TEXC_OFF', S.timing.TEXC_OFF);
p('TEN_DLY', S.timing.TEN_DLY); p('TMAXSTEP', S.timing.TMAXSTEP);
p('TSIM', S.timing.TSTART + 6 * S.timing.TSLOT + 50e-6);
tconv = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc;
p('TCONV_ADC', tconv); p('TSMP_ADC', S.adc.smp_cycles / S.adc.fadc);
fprintf(fid, '\n* ---- supplies ----\n');
f = fieldnames(S.supply);
for i = 1:numel(f), p(f{i}, S.supply.(f{i})); end
fprintf(fid, '\n* ---- dividers ----\n');
R1Ls = [S.board.R1L(1:3) S.board.R1Lref];
for s = 1:6, p(sprintf('R1L_%d', INP(s)), R1Ls(s)); end
for k = 1:3, p(sprintf('R1H_%d', k), S.board.R1H(k)); end
p('R2_VAL', S.div.R2); p('C1_VAL', S.div.C1);
p('RREF14', S.board.RREF(1)); p('RREF15', S.board.RREF(2)); p('RREF16', S.board.RREF(3));
fprintf(fid, '\n* ---- multiplexers ----\n');
f = fieldnames(S.mux);
for i = 1:numel(f), p(f{i}, S.mux.(f{i})); end
fprintf(fid, '\n* ---- cable and ESD ----\n');
p('RCAB_M', S.cable.RCAB_M); p('CCAB_M', S.cable.CCAB_M); p('CESD', S.cable.CESD); p('ILK_ESD', S.cable.ILK_ESD);
for k = 1:3, p(sprintf('LEN_%d', k), lenv(k)); end
fprintf(fid, '\n* ---- probes (resistance set directly by MATLAB) ----\n');
for k = 1:3
    p(sprintf('T%d', k), 25); p(sprintf('R25_%d', k), 10e3); p(sprintf('B_%d', k), 3950);
    p(sprintf('RP%d', k), Rp(k));
end
fprintf(fid, '\n* ---- range per channel: 0 = R1L (2.00k), 1 = R1H (10.0k) ----\n');
for k = 1:3, p(sprintf('RNG%d', k), rng(k)); end
fprintf(fid, '\n* ---- faults ----\n');
for k = 1:3
    p(sprintf('OPEN_%d', k), S.fault.OPEN(k)); p(sprintf('SHORT_%d', k), S.fault.SHORT(k));
    p(sprintf('RBAD_%d', k), Rbad(k)); p(sprintf('RLEAK_%d', k), S.fault.RLEAK(k));
    p(sprintf('FV_%d', k), S.fault.FV(k));
end
p('VFAULT', S.fault.VFAULT); p('RFV', S.fault.RFV); p('RSHORT', S.fault.RSHORT);
fprintf(fid, '\n* ---- interference (added in MATLAB) ----\n');
p('EMI_DIFF', 0); p('EMI_F', 1);
fprintf(fid, '\n* ---- U112 TLV9062 ----\n');
f = fieldnames(S.opa);
for i = 1:numel(f), p(f{i}, S.opa.(f{i})); end
fprintf(fid, '\n* ---- ADC pin ----\n');
f = fieldnames(S.adcpin);
for i = 1:numel(f), p(f{i}, S.adcpin.(f{i})); end
fclose(fid);

fn = fullfile(folder, 'th3_meas.txt');
fid = fopen(fn, 'w');
fprintf(fid, '* th3_meas.txt - per-slot .meas (written by MATLAB)\n');
for s = 1:6
    t0 = S.timing.TSTART + (s - 1) * S.timing.TSLOT;
    ta = t0 + S.timing.TSETTLE;  tb = t0 + S.timing.TEXC_OFF;
    fprintf(fid, '.meas TRAN va%d AVG V(ADC_TA) FROM=%.9g TO=%.9g\n', s, ta, tb);
    fprintf(fid, '.meas TRAN vr%d AVG V(3V3_A) FROM=%.9g TO=%.9g\n', s, ta, tb);
    fprintf(fid, '.meas TRAN vd%d MIN V(3V3_A) FROM=%.9g TO=%.9g\n', s, t0, tb);
end
fclose(fid);
end
