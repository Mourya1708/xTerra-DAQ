function out = adc_model(action, varargin)
% adc_model  Behavioural STM32H7R3 12-bit SAR ADC + hardware oversampler.

switch action
    case 'make'
        P = varargin{1};
        A = P;
        A.fs = 2^P.bits;
        s0 = rand('state'); n0 = randn('state');                     %#ok<RAND>
        rand('state', P.seed); randn('state', P.seed);               %#ok<RAND>
        e = (1:A.fs - 1) - 0.5 + P.dnl_sigma * randn(1, A.fs - 1);   % code edges
        for i = 1:size(P.wide_codes, 1)
            c = P.wide_codes(i, 1); w = P.wide_codes(i, 2);
            if c >= 1 && c < A.fs - 1
                e(c) = e(c) - w / 2;  e(c + 1) = e(c + 1) + w / 2;    % code c is (1 + w) LSB wide
            end
        end
        e = sort(e);
        e = e + (1:numel(e)) * 1e-9;                                  % strictly increasing
        A.edges = e;
        A.rphase = 2 * pi * rand(1, 8);  A.ramp = randn(1, 8) ./ (1:8);
        A.tab_noise = P.lin_noise_lsb * randn(1, A.fs + 1);          % table measurement error
        rand('state', s0); randn('state', n0);                       %#ok<RAND>
        x = linspace(0, 1, 4097);
        A.shape_peak = max(abs(inl_shape(A, x)));
        if A.shape_peak == 0, A.shape_peak = 1; end
        out = A;

    case 'inl'
        A = varargin{1}; u = varargin{2};
        out = A.inl_lsb * inl_shape(A, min(max(u / A.fs, 0), 1)) / A.shape_peak;

    case 'table'
        A = varargin{1}; c = varargin{2};
        if ~A.lin_table, out = zeros(size(c)); return; end
        inl = adc_model('inl', A, c);
        ci = min(max(round(c), 0), A.fs);
        out = inl * (1 - A.lin_resid) + reshape(A.tab_noise(ci + 1), size(c));

    case 'static'
        A = varargin{1}; u = varargin{2};
        y = u * (1 + A.gain_lsb / A.fs) + A.offset_lsb;
        y = y + adc_model('inl', A, y);
        out = min(max(y, 0), A.fs - 1);                % mean of a well-dithered quantiser

    case 'convert'
        A = varargin{1}; u = varargin{2}(:);
        y = u * (1 + A.gain_lsb / A.fs) + A.offset_lsb;
        y = y + adc_model('inl', A, y);
        y = y + A.noise_lsb * randn(size(y));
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
saw  = (mod(x * 8, 1) - 0.5) .* (x > 0 & x < 1);              % steps at the major carries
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
