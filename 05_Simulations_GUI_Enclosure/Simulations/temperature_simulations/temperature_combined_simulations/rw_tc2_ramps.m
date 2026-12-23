function R = rw_tc2_ramps(P)
out = fullfile(P.out, 'TC2_ramps');
st = rw_style();
S0 = rw_setup(P, 'field', 'field');
C = rw_char(rw_channels(S0, 10e3 * ones(1, 3), 3950));
A = rw_adc('make', S0.adc);
S = rw_channels(S0, P.PROBE_R25 * ones(1, 3), P.PROBE_B);
TF = S.timing.TFRAME;
R.summary = {}; rows = {};
nsc = numel(P.TC2.RATES);
emax = nan(nsc, 3);
for is = 1:nsc
    rate = P.TC2.RATES(is); nm = P.TC2.NAMES{is}; lab = P.TC2.LABELS{is};
    if isinf(rate), tr = 0; else, tr = (P.TC2.T_HI - P.TC2.T_LO) / rate; end
    tstop = P.TC2.HOLD_PRE + tr + P.TC2.SETTLE_TAU * P.PROBE_TAU + P.TC2.HOLD_POST;
    t = (0:ceil(tstop / TF))' * TF;
    ts = P.TC2.HOLD_PRE;
    X = [rw_ramp(t, P.TC2.T_LO, P.TC2.T_HI, rate, ts), rw_ramp(t, P.TC2.T_HI, P.TC2.T_LO, rate, ts), ...
         P.TC2.STATIC_T * ones(size(t))];
    fprintf('\n[TC2] %s: %d frames (%.0f s of real time)\n', lab, numel(t), t(end));
    O = rw_engine(S, C, A, X, struct('tau', P.PROBE_TAU, 'seed', 20 + is));
    chn = {sprintf('CH1  %g -> %g degC', P.TC2.T_LO, P.TC2.T_HI), sprintf('CH2  %g -> %g degC', P.TC2.T_HI, P.TC2.T_LO), ...
           sprintf('CH3  static %g degC', P.TC2.STATIC_T)};
    hold_win = t >= t(end) - P.TC2.HOLD_POST;
    for k = 1:3
        v = O.valid(:, k);
        e = O.T_rep(:, k) - O.T_true(:, k); e(1:2) = NaN;
        lagv = O.T_rep(:, k) - O.T_med(:, k);
        sw = find(diff(O.rng(:, k)) ~= 0);
        Tsw = O.T_true(sw, k);
        fin = X(end, k);
        bad = abs(O.T_rep(:, k) - fin) > P.PASS_LIMIT | isnan(O.T_rep(:, k));
        tend = ts + tr;
        ib = find(bad & t >= tend, 1, 'last');
        if k == 3, tset = 0; elseif isempty(ib), tset = 0; else, tset = t(min(ib + 1, end)) - tend; end
        rp = O.T_rep(hold_win, k) - O.T_true(hold_win, k); res = max(rp) - min(rp);
        emax(is, k) = max(abs(e(v)));
        pass = emax(is, k) <= P.PASS_LIMIT && res <= P.RES_LIMIT;
        if isempty(Tsw), swtxt = '-'; else, swtxt = sprintf('%.1f ', Tsw); end
        rows(end + 1, :) = {lab, chn{k}, rate, emax(is, k), sqrt(mean(e(v & ~isnan(e)).^2)), max(abs(lagv(~isnan(lagv)))), ...
            numel(sw), strtrim(swtxt), sum(~v), tset, res, double(pass)};
        fprintf('   %-24s max|reported-probe| %.3f degC, max lag %.1f degC, %d range switch(es), settle %.1f s, p-p %.3f degC -> %s\n', ...
            chn{k}, emax(is, k), max(abs(lagv(~isnan(lagv)))), numel(sw), tset, res, rw_pf(pass));
        R.summary(end + 1, :) = rw_row('TC2', sprintf('%s, %s', lab, chn{k}), 'max |reported - probe| (degC)', emax(is, k), P.PASS_LIMIT, emax(is, k) <= P.PASS_LIMIT);
        R.summary(end + 1, :) = rw_row('TC2', sprintf('%s, %s', lab, chn{k}), 'resolution p-p after settling (degC)', res, P.RES_LIMIT, res <= P.RES_LIMIT);
    end
    h = rw_fig(sprintf('TC2 %s io', nm), 1400, 1000);
    for k = 1:3
        subplot(3, 1, k); hold on;
        plot(t, O.T_med(:, k), '-', 'Color', st.input, 'LineWidth', 2);
        plot(t, O.T_rep(:, k), '.', 'Color', st.output, 'MarkerSize', 5);
        plot(t, O.T_true(:, k), '--', 'Color', st.probe, 'LineWidth', 1.4);
        hf = find(~O.valid(:, k));
        if ~isempty(hf), plot(t(hf), O.T_true(hf, k), 'd', 'Color', st.held, 'MarkerFaceColor', st.held, 'MarkerSize', 7); end
        sw = find(diff(O.rng(:, k)) ~= 0);
        yl = ylim;
        for j = 1:numel(sw)
            plot(t(sw(j)) * [1 1], yl, ':', 'Color', st.range, 'LineWidth', 1.5);
            text(t(sw(j)), yl(1) + 0.1 * diff(yl), sprintf('  %s -> %s at %.1f degC', rw_rname(O.rng(sw(j), k)), ...
                rw_rname(O.rng(sw(j) + 1, k)), O.T_true(sw(j), k)), 'Color', st.range, 'FontSize', 9);
        end
        grid on; box on; ylabel('temperature (degC)'); title(chn{k});
        lg = {'input: medium temperature', 'output: reported by firmware', sprintf('probe temperature (tau = %g s)', P.PROBE_TAU)};
        if ~isempty(hf), lg{end + 1} = 'frame held (RERANGE)'; end
        if ~isempty(sw), lg{end + 1} = 'range switch'; end
        legend(lg, 'Location', 'eastoutside');
        if k == 3, xlabel('time (s)'); end
    end
    rw_tag(h, P, 'TC2 - Ramps / steps -20 <-> 200 degC', lab);
    rw_save(h, fullfile(out, sprintf('tc2_%s_in_out_vs_time.png', nm)));

    h = rw_fig(sprintf('TC2 %s err', nm), 1400, 1000);
    subplot(3, 1, 1); hold on;
    for k = 1:3, plot(t, O.T_rep(:, k) - O.T_true(:, k), '.', 'Color', st.pal(k, :), 'MarkerSize', 4); end
    rw_limits(t([1 end]), P.PASS_LIMIT, st.limit);
    grid on; box on; ylim([-0.6 0.6]); ylabel('reported - probe (degC)');
    title('Electronics + firmware error (reported minus probe temperature); dashed red = +-0.4 degC limit');
    legend(chn, 'Location', 'eastoutside');
    subplot(3, 1, 2); hold on;
    for k = 1:2, plot(t, O.T_rep(:, k) - O.T_med(:, k), '-', 'Color', st.pal(k, :), 'LineWidth', 1.3); end
    if ~isinf(rate)
        plot(t([1 end]), -rate * P.PROBE_TAU * [1 1], ':', 'Color', st.pal(1, :), 'LineWidth', 1.5);
        plot(t([1 end]), rate * P.PROBE_TAU * [1 1], ':', 'Color', st.pal(2, :), 'LineWidth', 1.5);
        legend([chn(1:2), {sprintf('theory CH1: -rate x tau = %.1f degC', -rate * P.PROBE_TAU), ...
            sprintf('theory CH2: +rate x tau = %.1f degC', rate * P.PROBE_TAU)}], 'Location', 'eastoutside');
    else
        legend(chn(1:2), 'Location', 'eastoutside');
    end
    grid on; box on; ylabel('reported - medium (degC)');
    title('Total error seen by the user including the probe thermal lag');
    subplot(3, 1, 3); hold on;
    for k = 1:3, stairs(t, O.rng(:, k) + 0.06 * (k - 2), '-', 'Color', st.pal(k, :), 'LineWidth', 1.6); end
    set(gca, 'YTick', [0 1], 'YTickLabel', {'R1L 2.00k', 'R1H 10.0k'}); ylim([-0.3 1.3]);
    grid on; box on; xlabel('time (s)'); ylabel('range'); title('Auto-range state per channel');
    legend(chn, 'Location', 'eastoutside');
    rw_tag(h, P, 'TC2 - Ramps / steps -20 <-> 200 degC', lab);
    rw_save(h, fullfile(out, sprintf('tc2_%s_errors.png', nm)));
    rw_csv(fullfile(out, sprintf('tc2_%s_timeseries.csv', nm)), {'t_s', 'CH1_medium_C', 'CH1_probe_C', 'CH1_reported_C', ...
        'CH1_range', 'CH1_flag', 'CH2_medium_C', 'CH2_probe_C', 'CH2_reported_C', 'CH2_range', 'CH2_flag', ...
        'CH3_medium_C', 'CH3_probe_C', 'CH3_reported_C'}, [t O.T_med(:, 1) O.T_true(:, 1) O.T_rep(:, 1) O.rng(:, 1) O.flag(:, 1) ...
        O.T_med(:, 2) O.T_true(:, 2) O.T_rep(:, 2) O.rng(:, 2) O.flag(:, 2) O.T_med(:, 3) O.T_true(:, 3) O.T_rep(:, 3)]);
end
h = rw_fig('TC2 summary', 1100, 600); hold on;
b = bar(emax);
for k = 1:min(3, numel(b)), set(b(k), 'FaceColor', st.pal(k, :)); end
plot([0.5 nsc + 0.5], [1 1] * P.PASS_LIMIT, '--', 'Color', st.limit, 'LineWidth', 1.5);
set(gca, 'XTick', 1:nsc, 'XTickLabel', P.TC2.LABELS); grid on; box on;
ylabel('max |reported - probe| (degC)'); title('TC2 worst electronics + firmware error per scenario');
legend({'CH1 up', 'CH2 down', 'CH3 static', '0.4 degC limit'}, 'Location', 'eastoutside');
rw_tag(h, P, 'TC2 - Ramps / steps -20 <-> 200 degC', 'summary of all scenarios');
rw_save(h, fullfile(out, 'tc2_summary.png'));
rw_csv(fullfile(out, 'tc2_summary.csv'), {'scenario', 'channel', 'rate_C_per_s', 'max_abs_reported_minus_probe_C', ...
    'rms_C', 'max_abs_reported_minus_medium_C', 'range_switches', 'probe_T_at_switch_C', 'frames_not_reported', ...
    'settle_time_to_0p4C_s', 'res_pp_after_settling_C', 'pass'}, rows);
end
