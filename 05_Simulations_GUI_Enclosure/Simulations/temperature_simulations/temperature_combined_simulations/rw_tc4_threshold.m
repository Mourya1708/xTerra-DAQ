function R = rw_tc4_threshold(P)
out = fullfile(P.out, 'TC4_range_threshold');
st = rw_style();
S0 = rw_setup(P, 'field', 'field');
C = rw_char(rw_channels(S0, 10e3 * ones(1, 3), 3950));
A = rw_adc('make', S0.adc);
S = rw_channels(S0, P.PROBE_R25 * ones(1, 3), P.PROBE_B);
TF = S.timing.TFRAME;
Thi = rw_T_of_R(S, 1, S.probe.R_TO_HI);
Tlo = rw_T_of_R(S, 2, S.probe.R_TO_LO);
t = (0:ceil(P.TC4.DURATION / TF))' * TF;
wob = P.TC4.WOBBLE(1) * sin(2 * pi * t / P.TC4.WOBBLE(2)) + P.TC4.WOBBLE(3) * sin(2 * pi * t / P.TC4.WOBBLE(4));
span = P.TC4.TRI(2) - P.TC4.TRI(1); per = 2 * span / P.TC4.TRI(3);
ph = mod(t, per) / per;
tri = P.TC4.TRI(1) + span * (1 - abs(1 - 2 * ph));
X = [Thi + wob, Tlo + wob, tri];
chn = {sprintf('CH1 dwelling at the 5.4 kOhm threshold (%.2f degC) with +-%.2g degC wobble', Thi, sum(P.TC4.WOBBLE([1 3]))), ...
       sprintf('CH2 dwelling at the 3.6 kOhm threshold (%.2f degC) with +-%.2g degC wobble', Tlo, sum(P.TC4.WOBBLE([1 3]))), ...
       sprintf('CH3 triangle %g <-> %g degC at %g degC/s (crosses both thresholds)', P.TC4.TRI(1), P.TC4.TRI(2), P.TC4.TRI(3))};
fprintf('\n[TC4] %d frames (%.0f s)\n', numel(t), t(end));
O = rw_engine(S, C, A, X, struct('tau', P.PROBE_TAU, 'seed', 41));
ideal = zeros(size(O.rng)); ideal(1, :) = O.rng(1, :);
for f = 2:numel(t)
    for k = 1:3
        r = O.R_true(f - 1, k); s = ideal(f - 1, k);
        if r > S.probe.R_TO_HI, s = 1; elseif r < S.probe.R_TO_LO, s = 0; end
        ideal(f, k) = s;
    end
end
R.summary = {}; rows = {};
for k = 1:3
    sw = find(diff(O.rng(:, k)) ~= 0); swi = find(diff(ideal(:, k)) ~= 0);
    gap = min([diff(t(sw)); Inf]);
    thr = (O.rng(sw + 1, k) == 1) * S.probe.R_TO_HI + (O.rng(sw + 1, k) == 0) * S.probe.R_TO_LO;
    rerr = 100 * max([abs(O.R_true(sw, k) ./ thr - 1); 0]);
    e = O.T_rep(:, k) - O.T_true(:, k); e(1:2) = NaN; emx = max(abs(e(~isnan(e))));
    pass = numel(sw) <= numel(swi) + 0 && gap >= P.TC4.MIN_GAP && rerr <= P.TC4.SW_TOL_PCT && emx <= P.PASS_LIMIT;
    rows(end + 1, :) = {chn{k}, numel(sw), numel(swi), gap, rerr, sum(~O.valid(:, k)), emx, double(pass)};
    fprintf('   CH%d: %d range changes (ideal %d), min gap %.1f s, switch R within %.2f %% of threshold, max error %.3f degC -> %s\n', ...
        k, numel(sw), numel(swi), gap, rerr, emx, rw_pf(pass));
    R.summary(end + 1, :) = rw_row('TC4', chn{k}(1:3), 'range changes (limit = ideal hysteresis count)', numel(sw), numel(swi), numel(sw) <= numel(swi));
    R.summary(end + 1, :) = rw_row('TC4', chn{k}(1:3), 'max |reported - probe| (degC)', emx, P.PASS_LIMIT, emx <= P.PASS_LIMIT);
end
h = rw_fig('TC4 R', 1400, 1200);
for k = 1:3
    subplot(4, 1, k); hold on;
    lo = S.probe.R_TO_LO / 1e3; hi = S.probe.R_TO_HI / 1e3;
    patch([t(1) t(end) t(end) t(1)], [lo lo hi hi], [0.95 0.93 0.99], 'EdgeColor', 'none');
    plot(t, O.R_true(:, k) / 1e3, '-', 'Color', st.input, 'LineWidth', 1.8);
    plot(t, O.R_meas(:, k) / 1e3, '.', 'Color', st.output, 'MarkerSize', 4);
    plot(t([1 end]), [hi hi], '--', 'Color', st.pal(5, :), 'LineWidth', 1.5);
    plot(t([1 end]), [lo lo], '--', 'Color', st.pal(3, :), 'LineWidth', 1.5);
    sw = find(diff(O.rng(:, k)) ~= 0);
    if ~isempty(sw), plot(t(sw), O.R_meas(sw, k) / 1e3, 'p', 'Color', st.range, 'MarkerFaceColor', st.range, 'MarkerSize', 11); end
    grid on; box on; ylabel('R (kOhm)'); title(chn{k});
    lg = {'hysteresis band (range kept)', 'input: true probe R', 'output: R measured by firmware', 'go to R1H above 5.4 kOhm', 'go to R1L below 3.6 kOhm'};
    if ~isempty(sw), lg{end + 1} = 'range switch'; end
    legend(lg, 'Location', 'eastoutside');
    if k < 3, yl = [min(O.R_true(:, k)) max(O.R_true(:, k))] / 1e3; ylim([yl(1) * 0.98, yl(2) * 1.02]); end
end
subplot(4, 1, 4); hold on;
for k = 1:3
    stairs(t, O.rng(:, k) + 0.1 * (k - 2), '-', 'Color', st.pal(k, :), 'LineWidth', 1.8);
    stairs(t, ideal(:, k) + 0.1 * (k - 2) + 0.03, ':', 'Color', st.pal(k, :) * 0.6, 'LineWidth', 1.5);
end
set(gca, 'YTick', [0 1], 'YTickLabel', {'R1L', 'R1H'}); ylim([-0.35 1.35]); grid on; box on;
xlabel('time (s)'); ylabel('range'); title('Range bit: firmware (solid) vs ideal hysteresis on the true R (dotted)');
legend({'CH1 firmware', 'CH1 ideal', 'CH2 firmware', 'CH2 ideal', 'CH3 firmware', 'CH3 ideal'}, 'Location', 'eastoutside');
rw_tag(h, P, 'TC4 - Auto-range thresholds 3.6 k / 5.4 k', 'resistance and range vs time');
rw_save(h, fullfile(out, 'tc4_R_and_range_vs_time.png'));
h = rw_fig('TC4 io', 1400, 1000);
for k = 1:3
    subplot(3, 1, k); hold on;
    plot(t, O.T_med(:, k), '-', 'Color', st.input, 'LineWidth', 2);
    plot(t, O.T_true(:, k), '--', 'Color', st.probe, 'LineWidth', 1.6);
    plot(t, O.T_rep(:, k), '.', 'Color', st.output, 'MarkerSize', 4);
    hf = find(~O.valid(:, k));
    if ~isempty(hf), plot(t(hf), O.T_true(hf, k), 'd', 'Color', st.held, 'MarkerFaceColor', st.held, 'MarkerSize', 7); end
    grid on; box on; ylabel('degC'); title(chn{k});
    lg = {'input: medium', sprintf('probe (tau = %g s)', P.PROBE_TAU), 'output: reported'};
    if ~isempty(hf), lg{end + 1} = 'frame held (RERANGE)'; end
    legend(lg, 'Location', 'eastoutside');
end
xlabel('time (s)');
rw_tag(h, P, 'TC4 - Auto-range thresholds 3.6 k / 5.4 k', 'input and output temperature vs time');
rw_save(h, fullfile(out, 'tc4_in_out_vs_time.png'));
rw_csv(fullfile(out, 'tc4_summary.csv'), {'channel', 'range_changes', 'ideal_changes', 'min_time_between_changes_s', ...
    'switch_R_error_pct', 'frames_held', 'max_abs_reported_minus_probe_C', 'pass'}, rows);
end
