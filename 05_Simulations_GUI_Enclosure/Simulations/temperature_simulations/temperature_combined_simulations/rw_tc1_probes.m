function R = rw_tc1_probes(P)
out = fullfile(P.out, 'TC1_probe_sweep');
st = rw_style();
S0 = rw_setup(P, 'field', 'field');
C = rw_char(rw_channels(S0, 10e3 * ones(1, 3), 3950));
A = rw_adc('make', S0.adc);
Tg = P.TC1.TEMPS(:)'; nT = numel(Tg);
R25s = P.TC1.R25(:)'; Bs = P.TC1.BETA(:)';
nR = numel(R25s); nB = numel(Bs);
E = nan(nR, nB, nT); RS = E;
detail = {}; R.summary = {};
for j = 1:nB
    for i = 1:nR
        S = rw_channels(S0, R25s(i) * ones(1, nT), Bs(j));
        X = repmat(Tg, P.TC1.FRAMES, 1);
        O1 = rw_engine(S, C, A, X, struct('seed', 10 + i + 10 * j));
        band = O1.R_true(1, :) > S.probe.R_TO_LO & O1.R_true(1, :) < S.probe.R_TO_HI;
        runs = {O1};
        if any(band)
            r0 = O1.rng(1, :); r0(band) = 1 - r0(band);
            runs{2} = rw_engine(S, C, A, X, struct('seed', 10 + i + 10 * j, 'rng0', r0));
        end
        for k = 1:nT
            ek = []; pk = [];
            for m = 1:numel(runs)
                O = runs{m}; use = 3:P.TC1.FRAMES; v = O.valid(use, k);
                ek = [ek; abs(O.err_rep(use(v), k))];
                if sum(v) > 2, tv = O.T_rep(use(v), k); pk = [pk; max(tv) - min(tv)]; end
            end
            if ~isempty(ek), E(i, j, k) = max(ek); end
            if ~isempty(pk), RS(i, j, k) = max(pk); end
            detail(end + 1, :) = {R25s(i), Bs(j), Tg(k), rw_rname(O1.rng(end, k)), E(i, j, k), RS(i, j, k)};
        end
        me = max(E(i, j, :)); mr = max(RS(i, j, :));
        inr = R25s(i) >= P.TC1.CLAIM(1) && R25s(i) <= P.TC1.CLAIM(2);
        fprintf('[TC1] R25 %6s  B %4d : max |error| %.3f degC, max p-p %.3f degC %s\n', rw_ohm(R25s(i)), Bs(j), me, mr, ...
            ifelse(inr, '', '(outside claimed R25 range)'));
        if inr
            R.summary(end + 1, :) = rw_row('TC1', sprintf('R25 %s B %d', rw_ohm(R25s(i)), Bs(j)), 'max |error| -20..200 degC (degC)', me, P.PASS_LIMIT, me <= P.PASS_LIMIT);
            R.summary(end + 1, :) = rw_row('TC1', sprintf('R25 %s B %d', rw_ohm(R25s(i)), Bs(j)), 'max resolution p-p (degC)', mr, P.RES_LIMIT, mr <= P.RES_LIMIT);
        end
    end
end
for what = 1:2
    if what == 1, M = E; nmv = '|error| (degC)'; lim = P.PASS_LIMIT; fn = 'tc1_error_vs_T.png'; ttl = 'worst |reported - probe| over the held frames';
    else, M = RS; nmv = 'resolution p-p (degC)'; lim = P.RES_LIMIT; fn = 'tc1_resolution_vs_T.png'; ttl = 'peak-to-peak of the reported value over the held frames'; end
    h = rw_fig('TC1 vs T', 1400, 380 * nB);
    for j = 1:nB
        subplot(nB, 1, j); hold on;
        for i = 1:nR
            plot(Tg, squeeze(M(i, j, :)), ['-' st.mk{i}], 'Color', st.pal(i, :), 'LineWidth', 1.6, ...
                'MarkerFaceColor', st.pal(i, :), 'MarkerSize', 5);
        end
        plot(Tg([1 end]), [lim lim], '--', 'Color', st.limit, 'LineWidth', 1.5);
        grid on; box on; xlim([Tg(1) Tg(end)]); ylabel(nmv);
        title(sprintf('B = %d K: %s', Bs(j), ttl));
        legend([arrayfun(@(r) sprintf('R25 = %s', rw_ohm(r)), R25s, 'UniformOutput', false), {'limit'}], 'Location', 'eastoutside');
        if j == nB, xlabel('probe temperature (degC)'); end
    end
    rw_tag(h, P, 'TC1 - Probe R25 / B sweep, steady state', sprintf('%d frames held per point', P.TC1.FRAMES));
    rw_save(h, fullfile(out, fn));
end
h = rw_fig('TC1 vs R25', 1400, 700);
for what = 1:2
    subplot(1, 2, what); hold on;
    if what == 1, M = max(E, [], 3); lim = P.PASS_LIMIT; yl = 'max |error| over -20..200 degC (degC)';
    else, M = max(RS, [], 3); lim = P.RES_LIMIT; yl = 'max resolution p-p (degC)'; end
    top = max([M(:); lim]) * 1.15;
    patch([R25s(1) * 0.8 P.TC1.CLAIM(1) P.TC1.CLAIM(1) R25s(1) * 0.8], [0 0 top top], [0.92 0.92 0.92], 'EdgeColor', 'none');
    for j = 1:nB
        plot(R25s, M(:, j), ['-' st.mk{j}], 'Color', st.pal(j + 4, :), 'LineWidth', 1.8, 'MarkerFaceColor', st.pal(j + 4, :), 'MarkerSize', 7);
    end
    plot([R25s(1) * 0.8 R25s(end) * 1.2], [lim lim], '--', 'Color', st.limit, 'LineWidth', 1.5);
    set(gca, 'XScale', 'log'); xlim([R25s(1) * 0.8 R25s(end) * 1.2]); ylim([0 top]);
    grid on; box on; xlabel('probe R25 (ohm)'); ylabel(yl);
    legend([{'outside claimed R25 range'}, arrayfun(@(b) sprintf('B = %d K', b), Bs, 'UniformOutput', false), {'limit'}], 'Location', 'northeast');
end
rw_tag(h, P, 'TC1 - Probe R25 / B sweep, steady state', 'worst point of each probe');
rw_save(h, fullfile(out, 'tc1_max_vs_R25.png'));
rw_csv(fullfile(out, 'tc1_detail.csv'), {'R25_ohm', 'B_K', 'T_C', 'range', 'max_abs_err_C', 'res_pp_C'}, detail);

Sx = rw_channels(S0, P.TC1.STAIR_R25, P.TC1.STAIR_B);
TF = Sx.timing.TFRAME;
lv = P.TC1.STAIR_LEVELS(:)';
nd = round(P.TC1.STAIR_DWELL / TF);
Tm = reshape(repmat(lv, nd, 1), [], 1);
t = (0:numel(Tm) - 1)' * TF;
X = repmat(Tm, 1, numel(P.TC1.STAIR_R25));
fprintf('[TC1] staircase: %d levels x %g s (%d frames)\n', numel(lv), P.TC1.STAIR_DWELL, numel(t));
O = rw_engine(Sx, C, A, X, struct('tau', P.PROBE_TAU, 'seed', 77));
nm = arrayfun(@(r, b) sprintf('R25 %s, B %d', rw_ohm(r), b), P.TC1.STAIR_R25, P.TC1.STAIR_B, 'UniformOutput', false);
h = rw_fig('TC1 staircase', 1400, 1100);
nC = numel(P.TC1.STAIR_R25);
srows = {};
for k = 1:nC
    subplot(nC + 1, 1, k); hold on;
    plot(t, O.T_med(:, k), '-', 'Color', st.input, 'LineWidth', 2);
    plot(t, O.T_true(:, k), '--', 'Color', st.probe, 'LineWidth', 1.6);
    plot(t, O.T_rep(:, k), '.', 'Color', st.output, 'MarkerSize', 4);
    grid on; box on; ylabel('degC'); title(nm{k});
    legend({'input: bath / medium', sprintf('probe (tau = %g s)', P.PROBE_TAU), 'output: reported'}, 'Location', 'eastoutside');
    for m = 1:numel(lv)
        idx = (m - 1) * nd + (nd - round(2 / TF) + 1:nd);
        srows(end + 1, :) = {nm{k}, lv(m), mean(O.T_rep(idx, k), 'omitnan') - lv(m), max(abs(O.T_rep(idx, k) - O.T_true(idx, k)))};
    end
end
subplot(nC + 1, 1, nC + 1); hold on;
for k = 1:nC, plot(t, O.T_rep(:, k) - O.T_true(:, k), '.', 'Color', st.pal(k, :), 'MarkerSize', 4); end
rw_limits(t([1 end]), P.PASS_LIMIT, st.limit);
ylim([-0.8 0.8]); grid on; box on; xlabel('time (s)'); ylabel('reported - probe (degC)');
title('Error of every reading (dashed red = +-0.4 degC)'); legend(nm, 'Location', 'eastoutside');
rw_tag(h, P, 'TC1 - Probe R25 / B sweep', sprintf('staircase input %g..%g degC, %g s per step', lv(1), lv(end), P.TC1.STAIR_DWELL));
rw_save(h, fullfile(out, 'tc1_staircase_in_out_vs_time.png'));
rw_csv(fullfile(out, 'tc1_staircase_levels.csv'), {'probe', 'level_C', 'settled_mean_reported_minus_level_C', 'max_abs_reported_minus_probe_C'}, srows);
end

function s = ifelse(c, a, b)
if c, s = a; else, s = b; end
end
