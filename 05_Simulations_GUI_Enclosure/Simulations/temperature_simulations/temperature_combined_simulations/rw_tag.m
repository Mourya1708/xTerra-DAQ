function rw_tag(h, P, tc, txt)
figure(h);
ax = findobj(h, 'type', 'axes');
for i = 1:numel(ax)
    if strcmpi(get(ax(i), 'Tag'), 'legend'), continue; end
    p = get(ax(i), 'Position');
    set(ax(i), 'Position', [p(1), p(2) * 0.93, p(3), p(4) * 0.93]);
end
s = sprintf('%s  |  %s  |  profile: field (%s)  |  probe tau = %g s  |  %s', tc, txt, P.PROFILE_TEXT, P.PROBE_TAU, P.stamp);
annotation(h, 'textbox', [0 0.965 1 0.035], 'String', s, 'EdgeColor', 'none', 'FontSize', 10, ...
    'FontWeight', 'bold', 'HorizontalAlignment', 'center', 'Interpreter', 'none', 'BackgroundColor', [0.93 0.95 1]);
end
