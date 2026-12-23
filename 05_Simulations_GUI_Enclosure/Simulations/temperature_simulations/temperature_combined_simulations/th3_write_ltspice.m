function info = th3_write_ltspice(S, folder, formula_mode)
% th3_write_ltspice  Write th3_settings.txt and th3_meas.txt from S (formula_mode = true: hand-editable).
if nargin < 2 || isempty(folder), folder = pwd; end
if nargin < 3, formula_mode = false; end
N = 3;
INP = [1 2 3 14 15 16];                       % hardware input number of each slot
[T_probe, R_probe, rng6, T_true] = th3_operating_point(S);
info.T_probe = T_probe; info.R_probe = R_probe; info.range = rng6(1:N); info.T_true = T_true;

% per-resistor tolerances (fixed seed -> same "board" every run)
s0 = rand('state');                                   %#ok<RAND>
rand('state', S.div.R1_SEED);                         %#ok<RAND>
tolL = S.div.R1_TOL * (2 * rand(1, 6) - 1);
tolH = S.div.R1_TOL * (2 * rand(1, N) - 1);
rand('state', s0);                                    %#ok<RAND>
info.R1L = S.div.R1L * (1 + tolL);  info.R1H = S.div.R1H * (1 + tolH);
info.RREF = S.div.RREF .* (1 + S.div.REF_ERR);

fn = fullfile(folder, 'th3_settings.txt');
fid = fopen(fn, 'w');
if fid < 0, error('Cannot write %s', fn); end
p = @(name, val) fprintf(fid, '.param %s=%.9g\n', name, val);
fprintf(fid, '* th3_settings.txt - every parameter of th3_rev9.asc (Rev 9, 3 thermistors)\n');
fprintf(fid, '* Written by MATLAB (th3_write_ltspice.m). You may also edit it by hand and run LTspice alone.\n');
fprintf(fid, '\n* ---- timing ----\n');
p('TSTART', S.timing.TSTART); p('TSLOT', S.timing.TSLOT); p('TEXC_OFF', S.timing.TEXC_OFF);
p('TEN_DLY', S.timing.TEN_DLY); p('TMAXSTEP', S.timing.TMAXSTEP);
p('TSIM', S.timing.TSTART + 6 * S.timing.TSLOT + 50e-6);
tconv = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc;
p('TCONV_ADC', tconv); p('TSMP_ADC', S.adc.smp_cycles / S.adc.fadc);
fprintf(fid, '\n* ---- supplies ----\n');
f = fieldnames(S.supply);
for i = 1:numel(f), p(f{i}, S.supply.(f{i})); end
fprintf(fid, '\n* ---- dividers: R1L / R1H per channel, references A14..A16, R2, C1 ----\n');
for s = 1:6, p(sprintf('R1L_%d', INP(s)), info.R1L(s)); end
for k = 1:N, p(sprintf('R1H_%d', k), info.R1H(k)); end
p('R2_VAL', S.div.R2); p('C1_VAL', S.div.C1);
p('RREF14', info.RREF(1)); p('RREF15', info.RREF(2)); p('RREF16', info.RREF(3));
fprintf(fid, '\n* ---- multiplexers ----\n');
f = fieldnames(S.mux);
for i = 1:numel(f), p(f{i}, S.mux.(f{i})); end
fprintf(fid, '\n* ---- cable and ESD ----\n');
p('RCAB_M', S.cable.RCAB_M); p('CCAB_M', S.cable.CCAB_M); p('CESD', S.cable.CESD); p('ILK_ESD', S.cable.ILK_ESD);
for k = 1:N, p(sprintf('LEN_%d', k), S.cable.LEN(k)); end
fprintf(fid, '\n* ---- probes: Tk = probe temperature incl. self-heating (degC), RPk = its resistance (ohm) ----\n');
Tw = T_probe; if formula_mode, Tw = T_true; end      % hand-editable file: plain temperatures
for k = 1:N
    p(sprintf('T%d', k), Tw(k)); p(sprintf('R25_%d', k), S.probe.R25(k)); p(sprintf('B_%d', k), S.probe.B(k));
end
for k = 1:N
    if formula_mode
        fprintf(fid, '.param RP%d={RNTC(T%d,R25_%d,B_%d)}\n', k, k, k, k);
    else
        p(sprintf('RP%d', k), R_probe(k));
    end
end
fprintf(fid, '\n* ---- range per channel: 0 = R1L (2.00k), 1 = R1H (10.0k) ----\n');
for k = 1:N, p(sprintf('RNG%d', k), rng6(k)); end
fprintf(fid, '\n* ---- faults (per channel) ----\n');
for k = 1:N
    p(sprintf('OPEN_%d', k), S.fault.OPEN(k)); p(sprintf('SHORT_%d', k), S.fault.SHORT(k));
    p(sprintf('RBAD_%d', k), S.fault.RBAD(k)); p(sprintf('RLEAK_%d', k), S.fault.RLEAK(k));
    p(sprintf('FV_%d', k), S.fault.FV(k));
end
p('VFAULT', S.fault.VFAULT); p('RFV', S.fault.RFV); p('RSHORT', S.fault.RSHORT);
fprintf(fid, '\n* ---- interference ----\n');
p('EMI_DIFF', S.emi.EMI_DIFF); p('EMI_F', S.emi.EMI_F);
fprintf(fid, '\n* ---- U112 TLV9062 ----\n');
f = fieldnames(S.opa);
for i = 1:numel(f), p(f{i}, S.opa.(f{i})); end
fprintf(fid, '\n* ---- ADC pin, sampling switch, dither ----\n');
f = fieldnames(S.adcpin);
for i = 1:numel(f), p(f{i}, S.adcpin.(f{i})); end
fclose(fid);

% ---- per-slot measurements ----
fn = fullfile(folder, 'th3_meas.txt');
fid = fopen(fn, 'w');
fprintf(fid, '* th3_meas.txt - per-slot .meas (slots 1-3 = CH1-CH3, 4-6 = A14-A16; written by MATLAB)\n');
for s = 1:6
    t0 = S.timing.TSTART + (s - 1) * S.timing.TSLOT;
    ta = t0 + S.timing.TSETTLE;  tb = t0 + S.timing.TEXC_OFF;
    fprintf(fid, '.meas TRAN va%d AVG V(ADC_TA) FROM=%.9g TO=%.9g\n', s, ta, tb);
    fprintf(fid, '.meas TRAN vr%d AVG V(3V3_A) FROM=%.9g TO=%.9g\n', s, ta, tb);
    fprintf(fid, '.meas TRAN vs%d FIND V(ADC_TA) AT=%.9g\n', s, ta);
    fprintf(fid, '.meas TRAN ve%d FIND V(ADC_TA) AT=%.9g\n', s, tb - 1e-6);
    fprintf(fid, '.meas TRAN vm%d AVG V(MEAS_A%d) FROM=%.9g TO=%.9g\n', s, INP(s), ta, tb);
    fprintf(fid, '.meas TRAN vd%d MIN V(3V3_A) FROM=%.9g TO=%.9g\n', s, t0, tb);
end
fclose(fid);
end
