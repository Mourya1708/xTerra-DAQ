function v = rw_raw_signal(W, name)
k = find(strcmpi(W.names, name), 1);
if isempty(k)
    error('Signal %s is not in the .raw file. Available: %s', name, strjoin(W.names, ', '));
end
v = W.data(:, k);
end
