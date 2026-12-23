function Rz = th3_simulate(S)
% th3_simulate  One case: LTspice circuit -> STM32 ADC model -> Rev 9 firmware -> print / save / plot.

folder = fileparts(mfilename('fullpath'));
if isempty(folder), folder = pwd; end
old = cd(folder);
cleanup = onCleanup(@() cd(old));
N = 3; NS = 6; fs = 2^S.adc.bits;
INP = [1 2 3 14 15 16];

%% 1. LTspice input files
info = th3_write_ltspice(S, folder);

%% 2. run LTspice
if S.run.run_ltspice
    exe = S.run.ltspice_exe;
    if ~exist(exe, 'file')
        error(['LTspice not found at %s.\nSet S.run.ltspice_exe (in th3_config.m or run_th3.m) ' ...
               'to the LTspice.exe on your PC.'], exe);
    end
    if exist('th3_rev9.raw', 'file'), delete('th3_rev9.raw'); end
    if exist('th3_rev9.log', 'file'), delete('th3_rev9.log'); end
    q = '"';
    exe_arg = [q exe q];
    asc_arg = [q fullfile(folder, 'th3_rev9.asc') q];
    net_arg = [q fullfile(folder, 'th3_rev9.net') q];
    c1 = sprintf('%s -netlist %s', exe_arg, asc_arg);
    fl = ''; if S.run.ascii_raw, fl = '-ascii '; end
    c2 = sprintf('%s -b %s%s', exe_arg, fl, net_arg);
    fprintf('[%s] making the netlist ...\n', S.run.tag);
    system(c1);
    fprintf('[%s] running LTspice (6 slots = 3.75 ms) ...\n', S.run.tag);
    t0 = tic; system(c2);
    fprintf('[%s] LTspice finished in %.0f s\n', S.run.tag, toc(t0));
    if ~exist('th3_rev9.raw', 'file')
        error('LTspice did not write th3_rev9.raw. Open th3_rev9.log (or run th3_rev9.asc by hand) to see why.');
    end
    copyfile('th3_settings.txt', 'th3_settings_used.txt');
else
    if exist('th3_settings_used.txt', 'file')
        a = fileread('th3_settings.txt'); b = fileread('th3_settings_used.txt');
        if ~strcmp(a, b)
            warning(['run_ltspice = false, but the circuit settings differ from the ones the existing ' ...
                     'th3_rev9.raw was simulated with. Results mix two cases. Set run_ltspice = true.']);
        end
    end
end

%% 3. read the simulation
have_log = exist('th3_rev9.log', 'file') == 2;
if have_log
    try, m = read_ltspice_log('th3_rev9.log'); catch, have_log = false; end
end
if S.run.use_raw
    W = read_ltspice_raw('th3_rev9.raw');
    tt = W.time; vadc = raw_signal(W, 'V(ADC_TA)'); vref = raw_signal(W, 'V(3V3_A)');
elseif ~have_log
    error('use_raw = false needs th3_rev9.log with the .meas results.');
end

%% 4. ADC: every conversion of every slot
A = adc_model('make', S.adc);
Tconv = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc;
Tsmp = S.adc.smp_cycles / S.adc.fadc;
n = S.adc.nsamp;
if S.timing.TSETTLE + (n - 1) * Tconv + Tsmp > S.timing.TEXC_OFF + 1e-12
    warning('The %d conversions run past EXC_EN off (%.1f us): late samples see the node collapsing.', ...
        n, S.timing.TEXC_OFF * 1e6);
end
codes = zeros(n, NS); words = zeros(floor(n / S.adc.ovs_ratio), NS); total = zeros(1, NS);
mean_code = zeros(1, NS); q_analog = zeros(1, NS); v_slot = zeros(1, NS); vref_min = zeros(1, NS);
mc = zeros(S.adc.mc_runs, NS);
settle_uV = zeros(1, NS);
for k = 1:NS
    ts0 = S.timing.TSTART + (k - 1) * S.timing.TSLOT;
    tn = ts0 + S.timing.TSETTLE + (0:n - 1)' * Tconv + Tsmp;
    if S.run.use_raw
        vin = interp1(tt, vadc, tn);
        if strcmpi(S.adc.vref_mode, 'sim'), vr = interp1(tt, vref, tn); else, vr = S.supply.VLDO * ones(n, 1); end
        settle_uV(k) = (vin(1) - vin(end)) * 1e6;
        w = tt >= ts0 & tt <= ts0 + S.timing.TEXC_OFF;
        vref_min(k) = min(vref(w));
    else
        vin = m.(sprintf('va%d', k)) * ones(n, 1);
        vr = m.(sprintf('vr%d', k)) * ones(n, 1);
        if ~strcmpi(S.adc.vref_mode, 'sim'), vr(:) = S.supply.VLDO; end
        settle_uV(k) = (m.(sprintf('vs%d', k)) - m.(sprintf('ve%d', k))) * 1e6;
        vref_min(k) = m.(sprintf('vd%d', k));
    end
    u = vin ./ vr * fs;
    q_analog(k) = mean(vin ./ vr);
    v_slot(k) = mean(vin);
    r = adc_model('convert', A, u);
    codes(:, k) = r.codes; words(:, k) = r.words; total(k) = r.total;
    mean_code(k) = r.total * 2^S.adc.ovs_shift / n;
    for i = 1:S.adc.mc_runs
        r2 = adc_model('convert', A, u);
        mc(i, k) = r2.total * 2^S.adc.ovs_shift / n;
    end
end

%% 5. firmware
rng3 = info.range;
nf = min(S.fw.ref_frames, S.adc.mc_runs + 1);
ref_code = mean([mean_code(4:6); mc(1:nf - 1, 4:6)], 1);
R1act = info.R1L(4:6) + S.mux.RON_EXC;
q_nom = S.div.RREF ./ (S.div.RREF + R1act);
q_now = info.RREF ./ (info.RREF + R1act);
ref_stored = adc_model('static', A, fs * (q_analog(4:6) - (q_now - q_nom)));
F  = th3_firmware(S, A, mean_code(1:N), ref_code, ref_stored, rng3);
Fe = th3_firmware(S, A, mean_code(1:N), ref_code, ref_stored, rng3, struct('model', 'exact'));
Fa = th3_firmware(S, A, q_analog(1:N) * fs, q_analog(4:6) * fs, q_analog(4:6) * fs, rng3, ...
                  struct('model', 'exact', 'ideal', true));
T_med = S.probe.T_set(:)';
T_true = info.T_true;                       % = T_med except in spike cases (probe lag)
err_total = F.T - T_true;  err_elec = Fe.T - T_true;  err_analog = Fa.T - T_true;
err_medium = F.T - T_med;

% resolution: spread of repeated readings, converted with the local slope dcode/dT
sig = std(mc, 0, 1);
R25t = S.probe.R25 .* (1 + S.probe.R25_TOL); Bt = S.probe.B .* (1 + S.probe.B_TOL);
R1e = S.fw.R1L_EFF * (rng3 == 0) + S.fw.R1H_EFF * (rng3 == 1);
qf = @(T) (probe_true_R(T, R25t, Bt, S.probe.C3) + S.fw.RCAB_STORED) ./ ...
          (probe_true_R(T, R25t, Bt, S.probe.C3) + S.fw.RCAB_STORED + R1e);
slope = abs(qf(info.T_probe + 0.05) - qf(info.T_probe - 0.05)) / 0.1 * fs;   % LSB per degC
res_pp = 6.6 * sig(1:N) ./ slope;
sig0 = sig; sig0(sig0 == 0) = NaN;             % saturated slot: no spread
eff_bits = log2(fs ./ sig0);                   % rms effective resolution of the averaged reading
nf_bits  = log2(fs ./ (6.6 * sig0));           % noise-free (peak-to-peak) resolution

%% 6. SNR and ENOB (full-scale sine convention: ENOB = (SNR - 1.76) / 6.02)
FSrms = fs / (2 * sqrt(2));
onoff = {'off', 'on'};
db = @(x) 20 * log10(FSrms ./ x);
enob = @(snr) (snr - 1.76) / 6.02;
sig1 = max(std(codes, 0, 1), 1 / sqrt(12));
sigA = max(sig, 1 / sqrt(12 * n));
e_raw = mean_code - q_analog * fs;                             % LSB, before any correction
e_cal = nan(1, NS);
e_cal(1:N) = (F.q - Fa.q) * fs;                                % LSB, after the Rev 9 calibration
e_cal(4:6) = F.anchor_resid_lsb;
SNR1 = db(sig1);      ENOB1 = enob(SNR1);
SNRA = db(sigA);      ENOBA = enob(SNRA);
SNDR_raw = db(sqrt(sigA.^2 + e_raw.^2));  ENOB_raw = enob(SNDR_raw);
SNDR_cal = db(sqrt(sigA.^2 + e_cal.^2));  ENOB_cal = enob(SNDR_cal);

% bit widths
wmax = floor(S.adc.ovs_ratio * (fs - 1) / 2^S.adc.ovs_shift);
word_bits = ceil(log2(wmax + 1));
tmax = floor(n / S.adc.ovs_ratio) * wmax;
total_bits = ceil(log2(tmax + 1));

%% 7. print
lab = {'CH1', 'CH2', 'CH3', 'A14 63.4R', 'A15 93.1k', 'A16 698R'};
fprintf('\n================ %s ================\n', S.run.tag);
fprintf('ADC: %d-bit, %.3g MSPS, %d conversions per reading, oversampler x%d >> %d\n', ...
    S.adc.bits, 1e-6 / Tconv, n, S.adc.ovs_ratio, S.adc.ovs_shift);
fprintf('ADC errors: offset %.2g LSB, gain %.2g LSB, INL %.2g LSB (%s), DNL sigma %.2g LSB, noise %.2g LSB rms, linearity table %s\n', ...
    S.adc.offset_lsb, S.adc.gain_lsb, S.adc.inl_lsb, S.adc.inl_shape, S.adc.dnl_sigma, S.adc.noise_lsb, ...
    onoff{S.adc.lin_table + 1});
fprintf('Word widths: raw code %d bits | oversampler word %d bits | sum of %d words %d bits (max %d)\n', ...
    S.adc.bits, word_bits, floor(n / S.adc.ovs_ratio), total_bits, tmax);

fprintf('\n--- ADC output per slot ---\n');
fprintf('%-10s %9s %-17s %-12s %9s %-*s %11s\n', 'Slot', 'V(ADC) V', 'last raw code', 'first word', ...
    'sum', total_bits, 'sum in binary', 'mean code');
for k = 1:NS
    fprintf('%-10s %9.6f %4d %s %5d 0x%04X %9d %s %11.4f\n', lab{k}, v_slot(k), ...
        codes(end, k), dec2bin(codes(end, k), S.adc.bits), words(1, k), words(1, k), ...
        total(k), dec2bin(total(k), total_bits), mean_code(k));
end

fprintf('\n--- Effective bits per slot (ENOB = (SNR - 1.76) / 6.02, full-scale sine convention) ---\n');
fprintf('%-10s | %7s %7s %6s | %8s %7s %6s | %8s %6s | %8s %6s | %6s %6s\n', 'Slot', ...
    'sig LSB', 'SNR dB', 'ENOB', 'sig LSB', 'SNR dB', 'ENOB', 'err LSB', 'ENOB', 'err LSB', 'ENOB', 'ER', 'NF');
fprintf('%-10s | %-22s | %-23s | %-15s | %-15s | %-13s\n', '', 'one conversion', ...
    sprintf('averaged (%d conv.)', n), 'accuracy, raw', 'accuracy, cal', 'resolution');
for k = 1:NS
    fprintf('%-10s | %7.3f %7.2f %6.2f | %8.4f %7.2f %6.2f | %+8.2f %6.2f | %+8.3f %6.2f | %6.2f %6.2f\n', ...
        lab{k}, sig1(k), SNR1(k), ENOB1(k), sigA(k), SNRA(k), ENOBA(k), e_raw(k), ENOB_raw(k), ...
        e_cal(k), ENOB_cal(k), eff_bits(k), nf_bits(k));
end
fprintf(['one conversion = noise of the raw codes in the slot | averaged = spread of the reading over %d frames\n' ...
         'accuracy raw = averaged noise + offset/gain/INL of the raw ADC | accuracy cal = after linearity table + reference fit\n' ...
         '(references: err = anchor residual) | ER = log2(4096/sigma), NF = log2(4096/(6.6 sigma)) of the averaged reading\n'], ...
         S.adc.mc_runs);
fprintf('Mean over CH1-CH3: ENOB one conversion %.2f | averaged %.2f | accuracy raw %.2f | accuracy cal %.2f bits\n', ...
    mean(ENOB1(1:N)), mean(ENOBA(1:N)), mean(ENOB_raw(1:N)), mean(ENOB_cal(1:N)));

fprintf('\n--- Temperature per channel ---\n');
fprintf('%-4s %7s %8s %8s %3s %10s %9s %8s %8s %8s %8s %8s  %s\n', 'CH', 'T med', 'T true', 'T probe', 'rng', ...
    'R probe', 'T meas', 'err', 'err elec', 'err ana', 'res p-p', 'settle', 'flags');
fprintf('%-4s %7s %8s %8s %3s %10s %9s %8s %8s %8s %8s %8s\n', '', 'degC', 'degC', 'degC', '', 'ohm', 'degC', ...
    'degC', 'degC', 'degC', 'degC', 'uV');
rl = {'LO', 'HI'};
for k = 1:N
    fl = '';
    if F.open(k), fl = [fl 'OPEN ']; end
    if F.short(k), fl = [fl 'SHORT ']; end
    if F.saturated(k), fl = [fl 'SAT ']; end
    if ~strcmpi(S.fw.model{k}, 'sh3'), fl = [fl 'model=' S.fw.model{k} ' ']; end
    fprintf('%-4d %7.2f %8.3f %8.3f %3s %10.1f %9.3f %+8.3f %+8.3f %+8.3f %8.4f %8.1f  %s\n', k, T_med(k), ...
        T_true(k), info.T_probe(k), rl{rng3(k) + 1}, info.R_probe(k), F.T(k), err_total(k), err_elec(k), ...
        err_analog(k), res_pp(k), settle_uV(k), fl);
end
fprintf(['T med = medium | T true = probe without self-heating (= T med unless a spike is still settling)\n' ...
         'err = total (circuit + ADC + firmware + probe model) | err elec = with the exact probe law | ' ...
         'err ana = analogue only (perfect ADC)\nres p-p = 6.6 x rms spread | settle = first - last ADC-pin sample in the window\n']);
if S.spike.on
    fprintf('Spike: medium %s -> %s degC, probe tau %.3g s, read %.3g s after the spike, frame %d after the spike\n', ...
        mat2str(S.spike.T_before), mat2str(T_med), S.spike.tau, S.spike.t_after, S.spike.frame);
    fprintf('       error versus the medium (includes probe lag): %s degC\n', mat2str(round(err_medium * 1000) / 1000));
end
fprintf('\nReferences (code): 63.4R %.2f | 93.1k %.2f | 698R %.2f   anchor residuals (LSB): %s\n', ...
    ref_code(1), ref_code(2), ref_code(3), mat2str(round(F.anchor_resid_lsb * 1000) / 1000));
yn = {'no', 'YES'};
fprintf('Reference drift vs stored: %s %%   bank fault: %s\n', mat2str(round(F.ref_drift * 1e5) / 1e3), ...
    yn{F.bank_fault + 1});
fprintf('VREF+ (3V3_A) minimum in any slot: %.5f V (nominal %.3f V)\n', min(vref_min), S.supply.VLDO);
ok = ~(F.open | F.short);
we = max(abs(err_total(ok)));
pf = {'FAIL', 'PASS'};
wr = max(res_pp(ok));
pass = we <= S.run.pass_limit && wr <= S.run.res_limit;
fprintf('Worst |error|: total %.3f | electronics %.3f | analogue %.3f degC; worst res p-p %.4f degC\n', ...
    we, max(abs(err_elec(ok))), max(abs(err_analog(ok))), wr);
fprintf('Result: %s  (limits: |error| <= %.2f degC and resolution p-p <= %.2f degC)\n', pf{pass + 1}, ...
    S.run.pass_limit, S.run.res_limit);

%% 8. save
fn = sprintf('%s_results.csv', S.run.tag);
fid = fopen(fn, 'w');
fprintf(fid, ['slot,V_adc_V,last_code,first_word,sum,mean_code,sigma1_LSB,SNR1_dB,ENOB1,sigma_avg_LSB,SNR_avg_dB,ENOB_avg,' ...
    'err_raw_LSB,ENOB_acc_raw,err_cal_LSB,ENOB_acc_cal,ER_bits,NF_bits,settle_uV,' ...
    'T_medium_C,T_true_C,T_probe_C,range,R_probe_ohm,T_meas_C,err_C,err_elec_C,err_analog_C,res_pp_C,open,short,sat\n']);
for k = 1:NS
    fprintf(fid, '%s,%.7f,%d,%d,%d,%.5f,%.4f,%.3f,%.3f,%.5f,%.3f,%.3f,%.4f,%.3f,%.4f,%.3f,%.3f,%.3f,%.2f', ...
        lab{k}, v_slot(k), codes(end, k), words(1, k), total(k), mean_code(k), sig1(k), SNR1(k), ENOB1(k), ...
        sigA(k), SNRA(k), ENOBA(k), e_raw(k), ENOB_raw(k), e_cal(k), ENOB_cal(k), eff_bits(k), nf_bits(k), settle_uV(k));
    if k <= N
        fprintf(fid, ',%.3f,%.4f,%.4f,%s,%.3f,%.4f,%.4f,%.4f,%.4f,%.5f,%d,%d,%d\n', T_med(k), T_true(k), ...
            info.T_probe(k), rl{rng3(k) + 1}, info.R_probe(k), F.T(k), err_total(k), err_elec(k), ...
            err_analog(k), res_pp(k), F.open(k), F.short(k), F.saturated(k));
    else
        fprintf(fid, ',,,,,,,,,,,,,\n');
    end
end
fclose(fid);
adc_out.codes = codes; adc_out.words = words; adc_out.total = total; adc_out.mean_code = mean_code; %#ok<STRNU>
save(sprintf('%s_adc.mat', S.run.tag), 'adc_out', 'S');

Rz.S = S; Rz.info = info; Rz.F = F; Rz.T_meas = F.T; Rz.T_true = T_true; Rz.err_total = err_total;
Rz.err_elec = err_elec; Rz.err_analog = err_analog; Rz.err_medium = err_medium; Rz.res_pp = res_pp;
Rz.codes = codes; Rz.words = words; Rz.total = total; Rz.mean_code = mean_code; Rz.eff_bits = eff_bits;
Rz.bank_fault = F.bank_fault; Rz.settle_uV = settle_uV; Rz.word_bits = word_bits; Rz.total_bits = total_bits;
Rz.ref_code = ref_code; Rz.SNR1 = SNR1; Rz.ENOB1 = ENOB1; Rz.SNR_avg = SNRA; Rz.ENOB_avg = ENOBA;
Rz.ENOB_acc_raw = ENOB_raw; Rz.ENOB_acc_cal = ENOB_cal; Rz.worst_err = we; Rz.worst_res = wr; Rz.pass = pass;

%% 9. plots
if S.run.make_plots
    f1 = figure('Name', [S.run.tag ' error']);
    [Ts, ix] = sort(T_true);
    plot(Ts, err_total(ix), 'o-', Ts, err_elec(ix), 's--', Ts, err_analog(ix), 'd:', 'LineWidth', 1.2);
    hold on; xl = [min(T_true) - 10, max(T_true) + 10];
    plot(xl, [0.2 0.2], 'k:', xl, [-0.2 -0.2], 'k:', xl, [0.4 0.4], 'r:', xl, [-0.4 -0.4], 'r:'); hold off; grid on;
    xlabel('Probe temperature (degC)'); ylabel('Measured - true (degC)'); xlim(xl);
    legend('Total', 'Electronics + ADC (exact probe law)', 'Analogue only', '\pm0.2', '', '\pm0.4', '', 'Location', 'best');
    title(['Error - ' strrep(S.run.tag, '_', ' ')]);
    saveas(f1, sprintf('%s_error.png', S.run.tag));

    f3 = figure('Name', [S.run.tag ' ENOB']);
    bar([ENOB1; ENOBA; ENOB_raw; ENOB_cal]'); grid on;
    set(gca, 'XTickLabel', lab); ylabel('ENOB (bits)');
    legend('one conversion', sprintf('averaged (%d)', n), 'accuracy, raw ADC', 'accuracy, after calibration', 'Location', 'best');
    title(['Effective bits - ' strrep(S.run.tag, '_', ' ')]);
    saveas(f3, sprintf('%s_enob.png', S.run.tag));

    if S.run.use_raw
        f2 = figure('Name', [S.run.tag ' waveforms']);
        subplot(2, 1, 1); plot(tt * 1e3, vadc); grid on; ylabel('V(ADC\_TA) (V)');
        title('ADC pin: CH1, CH2, CH3, A14, A15, A16 (625 us slots)');
        subplot(2, 1, 2); plot(tt * 1e3, vref * 1e3 - S.supply.VLDO * 1e3); grid on;
        ylabel('V(3V3\_A) - nominal (mV)'); xlabel('time (ms)');
        saveas(f2, sprintf('%s_waveforms.png', S.run.tag));
    end
end
end
