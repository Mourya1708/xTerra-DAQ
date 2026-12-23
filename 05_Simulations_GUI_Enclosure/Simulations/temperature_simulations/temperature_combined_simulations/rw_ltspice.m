function L = rw_ltspice(S, Rp, rng, Rbad)
if nargin < 4, Rbad = zeros(1, 3); end
folder = S.run.folder;
old = cd(folder); cleanup = onCleanup(@() cd(old));
if ~exist(fullfile(folder, 'cache'), 'dir'), mkdir(fullfile(folder, 'cache')); end
rw_write_settings(S, Rp, rng, Rbad, folder);
txt = [fileread(fullfile(folder, 'th3_settings.txt')) fileread(fullfile(folder, 'th3_meas.txt')) ...
       sprintf('%d', S.adc.nsamp)];
cf = fullfile(folder, 'cache', ['lt2_' rw_hash(txt) '.mat']);
if S.run.use_cache && exist(cf, 'file')
    d = load(cf);
    if isfield(d, 'L') && isfield(d.L, 'key') && strcmp(d.L.key, txt) && ...
            isequal(d.L.Rp, Rp) && isequal(d.L.rng, rng) && isequal(d.L.Rbad, Rbad)
        L = d.L; return;
    end
    fprintf('    cache file %s does not match these settings - re-running LTspice\n', cf);
end
exe = S.run.ltspice_exe;
if ~exist(exe, 'file')
    error('LTspice not found at %s. Set LTSPICE_EXE in run_rw.m.', exe);
end
if exist('th3_rev9.raw', 'file'), delete('th3_rev9.raw'); end
q = '"';
asc = fullfile(folder, 'th3_rev9.asc');
net = fullfile(folder, 'th3_rev9.net');
c1 = sprintf('%s -netlist %s', [q exe q], [q asc q]);
c2 = sprintf('%s -b %s', [q exe q], [q net q]);
persistent net_done
if isempty(net_done) || ~exist(fullfile(folder, 'th3_rev9.net'), 'file')
    fprintf('    LTspice: making the netlist from th3_rev9.asc ...\n');
    [st_net, out_net] = system(c1);
    if st_net ~= 0 || ~exist(net, 'file')
        error('LTspice could not create the netlist from %s (status %d).\n%s', asc, st_net, out_net);
    end
    net_done = true;
end
t0 = tic;
[st, out] = system(c2);
if ~exist('th3_rev9.raw', 'file')
    error(['LTspice did not write th3_rev9.raw (status %d). Open th3_rev9.log, or open th3_rev9.asc ' ...
           'in LTspice and press Run to see the error.\n%s'], st, out);
end
W = rw_read_raw('th3_rev9.raw');
tt = W.time; vadc = rw_raw_signal(W, 'V(ADC_TA)'); v33 = rw_raw_signal(W, 'V(3V3_A)');
n = S.adc.nsamp;
Tconv = (S.adc.smp_cycles + S.adc.conv_cycles) / S.adc.fadc;  Tsmp = S.adc.smp_cycles / S.adc.fadc;
L.tn = zeros(n, 6); L.vin = zeros(n, 6); L.vref = zeros(n, 6); L.q = zeros(n, 6); L.vref_min = zeros(1, 6);
for k = 1:6
    ts0 = S.timing.TSTART + (k - 1) * S.timing.TSLOT;
    tn = ts0 + S.timing.TSETTLE + (0:n - 1)' * Tconv + Tsmp;
    L.tn(:, k) = tn;
    L.vin(:, k) = interp1(tt, vadc, tn);
    L.vref(:, k) = interp1(tt, v33, tn);
    L.q(:, k) = L.vin(:, k) ./ L.vref(:, k);
    w = tt >= ts0 & tt <= ts0 + S.timing.TEXC_OFF;
    L.vref_min(k) = min(v33(w));
end
step = max(1, floor(numel(tt) / 20000));
L.t = tt(1:step:end); L.vadc = vadc(1:step:end); L.v33 = v33(1:step:end);
L.Rp = Rp; L.rng = rng; L.Rbad = Rbad; L.runtime = toc(t0);
L.S_fault = S.fault;
L.key = txt;
save(cf, 'L');
fprintf('    LTspice run %s done in %.0f s\n', mat2str(round(Rp * 10) / 10, 6), L.runtime);
end
