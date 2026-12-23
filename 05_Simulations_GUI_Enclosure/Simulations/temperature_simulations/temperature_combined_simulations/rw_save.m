function rw_save(h, file)
[d, ~] = fileparts(file);
if ~isempty(d) && ~exist(d, 'dir'), mkdir(d); end
set(h, 'PaperPositionMode', 'auto');
print(h, file, '-dpng', '-r150');
close(h);
fprintf('    saved %s\n', file);
end
