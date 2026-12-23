function rw_csv(file, header, data)
[d, ~] = fileparts(file);
if ~isempty(d) && ~exist(d, 'dir'), mkdir(d); end
fid = fopen(file, 'w');
if fid < 0, error('Cannot write %s', file); end
fprintf(fid, '%s\n', strjoin(header, ','));
if isnumeric(data) || islogical(data)
    data = double(data);
    for i = 1:size(data, 1)
        fprintf(fid, '%s\n', strjoin(arrayfun(@num2s, data(i, :), 'UniformOutput', false), ','));
    end
else
    for i = 1:size(data, 1)
        c = data(i, :);
        for j = 1:numel(c)
            if ischar(c{j}), c{j} = c{j}; else, c{j} = num2s(double(c{j})); end
        end
        fprintf(fid, '%s\n', strjoin(c, ','));
    end
end
fclose(fid);
fprintf('    saved %s\n', file);
end
function s = num2s(v)
if isempty(v), s = ''; elseif isnan(v), s = 'NaN'; elseif v == round(v) && abs(v) < 1e9, s = sprintf('%d', v);
else, s = sprintf('%.6g', v); end
end
