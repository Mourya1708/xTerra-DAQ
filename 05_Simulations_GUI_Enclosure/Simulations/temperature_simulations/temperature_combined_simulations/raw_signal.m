function v = raw_signal(W, name)
% raw_signal  One signal from read_ltspice_raw, by name (case-insensitive), e.g. 'V(ADC_TA)'.
k = find(strcmpi(W.names, name), 1);
if isempty(k)
    error('Signal %s is not in the .raw file. Available: %s', name, strjoin(W.names, ', '));
end
v = W.data(:, k);
end
