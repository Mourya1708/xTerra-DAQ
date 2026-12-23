function m = read_ltspice_log(file)
% read_ltspice_log  .meas results from an LTspice .log file into a struct.
fid = fopen(file, 'r');
if fid < 0, error('%s not found. Run the simulation first.', file); end
raw = fread(fid, Inf, 'uint8=>uint8')';
fclose(fid);
if numel(raw) > 3 && any(raw(2:2:min(end, 200)) == 0), raw = raw(1:2:end); end
lines = regexp(char(raw), '\r?\n', 'split');
m = struct();
for i = 1:numel(lines)
    L = strtrim(lines{i});
    tok = regexp(L, '^(v[asemrd]\d+)\s*:[^=]*=\s*([-+]?[\d.]+(?:[eE][-+]?\d+)?)', 'tokens', 'once');
    if ~isempty(tok), m.(lower(tok{1})) = str2double(tok{2}); end
end
if ~isfield(m, 'va1')
    error('No .meas results in %s. Open it and check that the simulation finished.', file);
end
end
