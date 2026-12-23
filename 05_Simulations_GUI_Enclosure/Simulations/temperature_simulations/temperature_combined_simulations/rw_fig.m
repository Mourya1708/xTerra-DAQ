function h = rw_fig(name, w, hgt)
if nargin < 2, w = 1300; end
if nargin < 3, hgt = 800; end
h = figure('Visible', 'off', 'Name', name, 'Color', 'w', 'Position', [40 40 w hgt]);
set(h, 'DefaultTextInterpreter', 'none', 'DefaultAxesTickLabelInterpreter', 'none');
try, set(h, 'DefaultLegendInterpreter', 'none'); catch, end
end
