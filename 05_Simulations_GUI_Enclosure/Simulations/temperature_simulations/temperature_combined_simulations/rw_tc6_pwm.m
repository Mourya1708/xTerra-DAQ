function R = rw_tc6_pwm(P)
out = fullfile(P.out, 'TC6_motor_pwm');
st = rw_style();
S0 = rw_setup(P, 'field', 'field');
C = rw_char(rw_channels(S0, 10e3 * ones(1, 3), 3950));
A = rw_adc('make', S0.adc);
Tg = P.TC6.TEMPS(:)'; nT = numel(Tg);
S = rw_channels(S0, P.PROBE_R25 * ones(1, nT), P.PROBE_B);
fl = P.TC6.FREQS(:)'; nf = numel(fl);
Tc = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc; Tw = S.adc.nsamp * Tc;
tslot = S.timing.TSETTLE + (0:S.adc.nsamp - 1)' * Tc + S.adc.smp_cycles / S.adc.fadc;
X = repmat(Tg, P.TC6.FRAMES, 1);
rej = nan(nf, nT); perr = rej; terr = rej; rows = {}; R.summary = {};
fprintf('\n[TC6] PWM sweep, pickup %.2f mV, %d frequencies\n', S.emi.EMI_DIFF * 1e3, nf);
for i = 1:nf
    S1 = S; S1.emi.EMI_F = fl(i); S1.emi.phase_mode = 'random';
    Sf = S1; Sf.emi.HARM = 1; Sf.emi.HARM_A = 1;
    Soff = S1; Soff.emi.EMI_DIFF = 0;
    On  = rw_engine(S1, C, A, X, struct('seed', 60 + i));
    Off = rw_engine(Soff, C, A, X, struct('seed', 60 + i));
    for k = 1:nT
        R1top = (On.rng(end, k) == 0) * S.board.R1L(k) + (On.rng(end, k) == 1) * S.board.R1H(k) + S.mux.RON_EXC;
        Rloop = On.R_true(end, k) + 2 * S.cable.RCAB_M * S.cable.LEN(k);
        tau = (S.div.R2 + R1top * Rloop / (R1top + Rloop)) * S.div.C1;
        anode = S.emi.EMI_DIFF * R1top / (R1top + Rloop) / abs(1 + 1i * 2 * pi * fl(i) * tau);
        res = zeros(P.TC6.FRAMES, 1);
        Sh = Sf; Sh.emi.MAINS_A = 0; Sh.emi.MAINS2_A = 0;
        for f = 1:P.TC6.FRAMES
            tabs = (f - 1) * S.timing.TFRAME + mod(k - 1, 13) * S.timing.TSLOT + tslot;
            res(f) = mean(rw_interference(Sh, R1top, Rloop, tabs, S.emi.seed * 100003 + f));
        end
        rej(i, k) = 20 * log10(max(abs(res)) / anode);
        v = On.valid(3:end, k);
        e = On.err_rep(3:end, k); terr(i, k) = max(abs(e(v)));
        perr(i, k) = max(abs(On.T_rep(3:end, k) - Off.T_rep(3:end, k)));
        env = 20 * log10(min(1, 1 / (pi * fl(i) * Tw)));
        rows(end + 1, :) = {fl(i), Tg(k), rej(i, k), env, double(rej(i, k) <= env + 0.5), perr(i, k), terr(i, k), double(terr(i, k) <= P.PASS_LIMIT)};
    end
    fprintf('   %6.0f Hz: rejection %s dB, PWM-only error %s, total error %s degC\n', fl(i), mat2str(round(rej(i, :) * 10) / 10), ...
        mat2str(round(perr(i, :) * 1000) / 1000), mat2str(round(terr(i, :) * 1000) / 1000));
end
envm = 20 * log10(min(1, 1 ./ (pi * fl' * Tw)));
mrg = max(max(rej - repmat(envm, 1, nT)));
R.summary(end + 1, :) = rw_row('TC6', 'PWM sweep 2.5-25 kHz', 'rejection above the 1/(pi f T) envelope (dB)', mrg, 0.5, mrg <= 0.5);
R.summary(end + 1, :) = rw_row('TC6', 'PWM sweep 2.5-25 kHz', 'max error caused by PWM alone (degC)', max(perr(:)), P.PASS_LIMIT, max(perr(:)) <= P.PASS_LIMIT);
R.summary(end + 1, :) = rw_row('TC6', 'PWM sweep 2.5-25 kHz', 'max total error with PWM + hum + parts (degC)', max(terr(:)), P.PASS_LIMIT, max(terr(:)) <= P.PASS_LIMIT);

ff = logspace(log10(1e3), log10(30e3), 500);
h = rw_fig('TC6 rejection', 1400, 750); hold on;
plot(ff, 20 * log10(min(1, 1 ./ (pi * ff * Tw))), '-', 'Color', st.input, 'LineWidth', 2);
plot(ff, max(20 * log10(abs(sin(pi * ff * Tw) ./ (pi * ff * Tw)) + 1e-6), -60), '-', 'Color', [0.7 0.7 0.7], 'LineWidth', 1);
for k = 1:nT
    plot(fl, rej(:, k), st.mk{k}, 'Color', st.pal(k, :), 'MarkerFaceColor', st.pal(k, :), 'MarkerSize', 8 - k);
end
plot(ff([1 end]), [-16 -16], '--', 'Color', st.limit, 'LineWidth', 1.3);
set(gca, 'XScale', 'log'); xlim(ff([1 end])); ylim([-60 5]); grid on; box on;
xlabel('motor PWM frequency (Hz)'); ylabel('residual after 500 us average / pickup at node (dB)');
title('Rejection of non-synchronous PWM pickup measured at the real 1,280 conversion instants (worst phase over all frames)');
legend([{'worst-case envelope 1/(pi f T)', 'exact |sinc(f T)|'}, arrayfun(@(x) sprintf('measured, probe at %g degC', x), Tg, 'UniformOutput', false), {'-16 dB (f >= 4 kHz)'}], 'Location', 'southwest');
rw_tag(h, P, 'TC6 - Motor PWM interference', sprintf('pickup %.2f mV in the probe loop', S.emi.EMI_DIFF * 1e3));
rw_save(h, fullfile(out, 'tc6_rejection_vs_frequency.png'));
h = rw_fig('TC6 error', 1400, 750); hold on;
for k = 1:nT
    plot(fl / 1e3, terr(:, k), ['-' st.mk{k}], 'Color', st.pal(k, :), 'MarkerFaceColor', st.pal(k, :), 'LineWidth', 1.8);
    plot(fl / 1e3, perr(:, k), [':' st.mk{k}], 'Color', st.pal(k, :), 'LineWidth', 1.4);
end
plot(fl([1 end]) / 1e3, [1 1] * P.PASS_LIMIT, '--', 'Color', st.limit, 'LineWidth', 1.5);
grid on; box on; xlabel('motor PWM frequency (kHz)'); ylabel('worst |error| (degC)');
title('Worst error vs PWM frequency: solid = everything (PWM + hum + ripple + parts), dotted = PWM alone');
lg = {};
for k = 1:nT, lg = [lg, {sprintf('%g degC: total', Tg(k)), sprintf('%g degC: PWM alone', Tg(k))}]; end
legend([lg, {'0.4 degC limit'}], 'Location', 'eastoutside');
rw_tag(h, P, 'TC6 - Motor PWM interference', 'accuracy vs PWM frequency');
rw_save(h, fullfile(out, 'tc6_error_vs_frequency.png'));
rw_csv(fullfile(out, 'tc6_pwm_sweep.csv'), {'f_Hz', 'T_C', 'rejection_dB', 'envelope_dB', 'inside_envelope', ...
    'pwm_only_err_C', 'total_err_C', 'pass_0p4'}, rows);

TF = S.timing.TFRAME;
seg = P.TC6.PROFILE;
t = (0:ceil(sum(seg(:, 1)) / TF) - 1)' * TF;
g = zeros(size(t)); te = cumsum(seg(:, 1));
for s = size(seg, 1):-1:1, g(t < te(s)) = seg(s, 2); end
Sm = S; Sm.emi.EMI_F = P.FIELD.PWM_FREQ; Sm.emi.phase_mode = 'coherent';
Xm = repmat(Tg, numel(t), 1);
fprintf('[TC6] motor profile, %d frames\n', numel(t));
O = rw_engine(Sm, C, A, Xm, struct('seed', 66, 'emi_gain', g, 'tau', P.PROBE_TAU));
h = rw_fig('TC6 profile', 1400, 1100);
for k = 1:nT
    subplot(nT + 1, 1, k); hold on;
    plot(t, O.T_med(:, k), '-', 'Color', st.input, 'LineWidth', 2);
    plot(t, O.T_rep(:, k), '.', 'Color', st.output, 'MarkerSize', 5);
    plot(t, O.T_med(:, k) + P.PASS_LIMIT, '--', 'Color', st.limit, 'HandleVisibility', 'off');
    plot(t, O.T_med(:, k) - P.PASS_LIMIT, '--', 'Color', st.limit, 'HandleVisibility', 'off');
    grid on; box on; ylabel('degC'); ylim(Tg(k) + [-0.8 0.8]);
    title(sprintf('Probe at %g degC: input (black) and reported output (red); dashed = +-0.4 degC', Tg(k)));
    legend({'input: probe temperature', 'output: reported'}, 'Location', 'eastoutside');
end
subplot(nT + 1, 1, nT + 1);
stairs(t, g * S.emi.EMI_DIFF * 1e3, '-', 'Color', st.pal(5, :), 'LineWidth', 2); grid on; box on;
xlabel('time (s)'); ylabel('pickup (mV peak)');
title(sprintf('Motor activity: PWM %.0f Hz (+%g ppm vs ADC clock) pickup in each probe loop (off / cruise / stall)', P.FIELD.PWM_FREQ, P.FIELD.PWM_XTAL_PPM));
legend({'PWM pickup amplitude'}, 'Location', 'eastoutside');
rw_tag(h, P, 'TC6 - Motor PWM interference', 'motor off -> cruise -> stall -> cruise -> off');
rw_save(h, fullfile(out, 'tc6_motor_profile_in_out_vs_time.png'));
prow = {};
for s = 1:size(seg, 1)
    idx = t >= te(s) - seg(s, 1) & t < te(s);
    for k = 1:nT
        e = O.T_rep(idx, k) - O.T_true(idx, k);
        prow(end + 1, :) = {s, seg(s, 2) * S.emi.EMI_DIFF * 1e3, Tg(k), max(abs(e(~isnan(e)))), max(O.T_rep(idx, k)) - min(O.T_rep(idx, k))};
    end
end
mx = max(cell2mat(prow(:, 4)));
R.summary(end + 1, :) = rw_row('TC6', 'motor off/cruise/stall profile', 'max |reported - probe| (degC)', mx, P.PASS_LIMIT, mx <= P.PASS_LIMIT);
rw_csv(fullfile(out, 'tc6_motor_profile.csv'), {'segment', 'pickup_mV', 'T_C', 'max_abs_err_C', 'pp_C'}, prow);
end
