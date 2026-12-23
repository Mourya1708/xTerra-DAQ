function out = rw_adc(action, varargin)

switch action
    case 'make'
        P = varargin{1};
        A = P;
        A.fs = 2^P.bits;
        if ~isfield(A, 'table_mode'),    A.table_mode = 'oracle'; end
        if ~isfield(A, 'fix_n'),         A.fix_n = 24; end
        if ~isfield(A, 'fix_err_lsb'),   A.fix_err_lsb = 0.1; end
        if ~isfield(A, 'fix_interp'),    A.fix_interp = 'pchip'; end
        if ~isfield(A, 'fix_span'),      A.fix_span = [0.02 0.98]; end
        if ~isfield(A, 'inl_drift_lsb'), A.inl_drift_lsb = 0; end
        if ~isfield(A, 'lf_noise_lsb'),  A.lf_noise_lsb = 0; end
        s0 = rand('state'); n0 = randn('state');
        rand('state', P.seed); randn('state', P.seed);
        e = (1:A.fs - 1) - 0.5 + P.dnl_sigma * randn(1, A.fs - 1);
        for i = 1:size(P.wide_codes, 1)
            c = P.wide_codes(i, 1); w = P.wide_codes(i, 2);
            if c >= 1 && c < A.fs - 1
                e(c) = e(c) - w / 2;  e(c + 1) = e(c + 1) + w / 2;
            end
        end
        e = sort(e);
        e = e + (1:numel(e)) * 1e-9;
        A.edges = e;
        A.rphase = 2 * pi * rand(1, 8);  A.ramp = randn(1, 8) ./ (1:8);
        A.dphase = 2 * pi * rand(1, 8);  A.damp = randn(1, 8) ./ (1:8);
        A.tab_noise = P.lin_noise_lsb * randn(1, A.fs + 1);
        fix_noise = randn(1, A.fix_n);
        rand('state', s0); randn('state', n0);
        x = linspace(0, 1, 4097);
        A.shape_peak = max(abs(inl_shape(A, x)));
        if A.shape_peak == 0, A.shape_peak = 1; end
        d = drift_shape(A, x); A.drift_peak = max(abs(d)); if A.drift_peak == 0, A.drift_peak = 1; end

        A.drift_on = false;
        cj = linspace(A.fix_span(1), A.fix_span(2), A.fix_n) * A.fs;
        ej = rw_adc('static', A, cj) - cj + A.fix_err_lsb * fix_noise;
        pl = polyfit(cj, ej, 1);
        A.tab_codes = cj;
        A.tab_vals  = ej - polyval(pl, cj);
        A.drift_on = true;
        out = A;

    case 'inl'
        A = varargin{1}; u = varargin{2};
        xx = min(max(u / A.fs, 0), 1);
        out = A.inl_lsb * inl_shape(A, xx) / A.shape_peak;
        if A.drift_on && A.inl_drift_lsb ~= 0
            out = out + A.inl_drift_lsb * drift_shape(A, xx) / A.drift_peak;
        end

    case 'table'
        A = varargin{1}; c = varargin{2};
        if ~A.lin_table, out = zeros(size(c)); return; end
        if strcmpi(A.table_mode, 'oracle')
            on = A.drift_on; A.drift_on = false;
            inl = rw_adc('inl', A, c); A.drift_on = on;
            ci = min(max(round(c), 0), A.fs);
            out = inl * (1 - A.lin_resid) + reshape(A.tab_noise(ci + 1), size(c));
        else
            cc = min(max(c, A.tab_codes(1)), A.tab_codes(end));
            out = reshape(interp1(A.tab_codes, A.tab_vals, cc(:), A.fix_interp), size(c));
        end

    case 'static'
        A = varargin{1}; u = varargin{2};
        y = u * (1 + A.gain_lsb / A.fs) + A.offset_lsb;
        y = y + rw_adc('inl', A, y);
        out = min(max(y, 0), A.fs - 1);

    case 'convert'
        A = varargin{1}; u = varargin{2}(:);
        lf = 0; if numel(varargin) >= 3, lf = varargin{3}; end
        y = u * (1 + A.gain_lsb / A.fs) + A.offset_lsb;
        y = y + rw_adc('inl', A, y);
        y = y + A.noise_lsb * randn(size(y)) + lf;
        codes = interp1(A.edges, 1:numel(A.edges), y, 'previous');
        codes(y >= A.edges(end)) = numel(A.edges);
        codes(isnan(codes)) = 0;
        codes = min(max(codes, 0), A.fs - 1);
        n = numel(codes);
        r = A.ovs_ratio;
        ng = floor(n / r);
        words = floor(sum(reshape(codes(1:ng * r), r, ng), 1)' / 2^A.ovs_shift);
        out.codes = codes;
        out.words = words;
        out.total = sum(words);
end
end

function s = inl_shape(A, x)
bow  = 4 * x .* (1 - x);
sc   = 6 * sqrt(3) * x .* (1 - x) .* (1 - 2 * x);
saw  = (mod(x * 8, 1) - 0.5) .* (x > 0 & x < 1);
switch lower(A.inl_shape)
    case 'bow',      s = bow;
    case 's',        s = sc;
    case 'sawtooth', s = saw;
    case 'mixed',    s = 0.5 * bow + 0.3 * sc + 0.4 * saw;
    case 'random'
        s = zeros(size(x));
        for h = 1:8, s = s + A.ramp(h) * sin(2 * pi * h * x + A.rphase(h)); end
        s = s .* (4 * x .* (1 - x));
    otherwise,       s = zeros(size(x));
end
end

function s = drift_shape(A, x)
s = zeros(size(x));
for h = 1:8, s = s + A.damp(h) * sin(2 * pi * h * x + A.dphase(h)); end
s = s .* (4 * x .* (1 - x));
end
