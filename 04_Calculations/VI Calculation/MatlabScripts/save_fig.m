function save_fig(h, name)
%SAVE_FIG  Save figure h as results/<name>.png next to these scripts.
here = fileparts(mfilename('fullpath'));
out  = fullfile(here, 'results');
if ~exist(out, 'dir'), mkdir(out); end
print(h, fullfile(out, [name '.png']), '-dpng', '-r150');
end
