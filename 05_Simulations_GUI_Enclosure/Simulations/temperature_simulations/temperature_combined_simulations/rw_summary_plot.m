function rw_summary_plot(P, summary)
st = rw_style();
n = size(summary, 1);
if n == 0, return; end
v = cell2mat(summary(:, 4)); lim = cell2mat(summary(:, 5)); ps = cell2mat(summary(:, 6));
ratio = v ./ lim; ratio(lim == 0) = double(v(lim == 0) > 0) * 2; bad = ~isfinite(ratio); ratio(bad) = 2 * double(~ps(bad));
lab = strcat(summary(:, 1), {': '}, summary(:, 2), {' - '}, summary(:, 3));
h = rw_fig('summary', 1500, max(500, 22 * n + 150)); hold on;
for i = 1:n
    c = st.pal(3, :); if ~ps(i), c = st.output; end
    barh(i, min(ratio(i), 2), 0.7, 'FaceColor', c, 'EdgeColor', 'none');
end
plot([1 1], [0.4 n + 0.6], '--', 'Color', st.input, 'LineWidth', 1.5);
set(gca, 'YTick', 1:n, 'YTickLabel', lab, 'YDir', 'reverse', 'FontSize', 7, 'TickLabelInterpreter', 'none');
xlim([0 2]); ylim([0.4 n + 0.6]); grid on; box on;
xlabel('value / limit (green = pass, red = fail, 1 = at the limit, clipped at 2)');
title('Real-world test suite: every pass/fail metric against its limit');
rw_tag(h, P, 'SUMMARY - TC1, TC2, TC4, TC5, TC6', 'all metrics');
rw_save(h, fullfile(P.out, 'summary_realworld.png'));
end
