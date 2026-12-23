function W = read_ltspice_raw(file)
% read_ltspice_raw  Read an LTspice transient .raw file (binary or ASCII).
fid = fopen(file, 'r', 'ieee-le');
if fid < 0, error('%s not found. Run the LTspice simulation first.', file); end
bytes = fread(fid, Inf, 'uint8=>uint8')';
fclose(fid);

utf16 = numel(bytes) > 3 && bytes(2) == 0 && bytes(4) == 0;
if utf16
    nchk = min(numel(bytes), 200000);
    hdr = char(bytes(1:2:nchk));
else
    hdr = char(bytes(1:min(numel(bytes), 100000)));
end
kb = strfind(hdr, 'Binary:');
ka = strfind(hdr, 'Values:');
if ~isempty(kb), kmark = kb(1); is_bin = true; mark = 'Binary:';
elseif ~isempty(ka), kmark = ka(1); is_bin = false; mark = 'Values:';
else, error('%s: no Binary:/Values: section found.', file);
end
head = hdr(1:kmark - 1);
nv  = sscanf(head(strfind(head, 'No. Variables:') + 14:end), '%d', 1);
np  = sscanf(head(strfind(head, 'No. Points:') + 11:end), '%d', 1);
fl  = regexp(head, 'Flags:([^\r\n]*)', 'tokens', 'once');
alldouble = ~isempty(fl) && ~isempty(strfind(lower(fl{1}), 'double'));
vpos = strfind(head, 'Variables:');
vtxt = head(vpos(end) + 10:end);
vl = regexp(vtxt, '[\r\n]+', 'split');
names = {};
for i = 1:numel(vl)
    t = regexp(strtrim(vl{i}), '\s+', 'split');
    if numel(t) >= 2 && ~isempty(regexp(t{1}, '^\d+$', 'once'))
        names{end + 1} = t{2}; %#ok<AGROW>
    end
end
if numel(names) ~= nv, error('%s: expected %d variable names, found %d.', file, nv, numel(names)); end

% byte position of the data: just after the marker line
endmark = kmark + numel(mark);              % character index after 'Binary:'
if utf16
    p = 2 * (endmark - 1) + 1;              % byte index of the char after the marker
    while bytes(p) ~= 10, p = p + 2; end    % skip to the newline
    p = p + 2;
else
    p = endmark;
    while bytes(p) ~= 10, p = p + 1; end
    p = p + 1;
end

if is_bin
    raw = bytes(p:end);
    if alldouble
        D = typecast(raw(1:8 * nv * np), 'double');
        D = reshape(D, nv, np)';
    else
        rec = 8 + 4 * (nv - 1);
        np = min(np, floor(numel(raw) / rec));
        raw = reshape(raw(1:rec * np), rec, np);
        D = zeros(np, nv);
        D(:, 1) = typecast(reshape(raw(1:8, :), 1, []), 'double')';
        if nv > 1
            F = typecast(reshape(raw(9:end, :), 1, []), 'single');
            D(:, 2:end) = double(reshape(F, nv - 1, np)');
        end
    end
else
    if utf16, txt = char(bytes(p:2:end)); else, txt = char(bytes(p:end)); end
    vals = sscanf(strrep(txt, ',', ' '), '%f');
    vals = reshape(vals(1:(nv + 1) * np), nv + 1, np)';  % each point: index, then nv values
    D = vals(:, 2:end);
end
D(:, 1) = abs(D(:, 1));     % LTspice may flag points with a negative time
% remove repeated time points (keep the last)
[tu, iu] = unique(D(:, 1), 'last');
W.names = names;
W.data = D(iu, :);
W.time = tu;
end
