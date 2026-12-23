function rw_limits(x, lim, c)
plot(x, [lim lim], '--', 'Color', c, 'LineWidth', 1.2, 'HandleVisibility', 'off');
plot(x, -[lim lim], '--', 'Color', c, 'LineWidth', 1.2, 'HandleVisibility', 'off');
end
