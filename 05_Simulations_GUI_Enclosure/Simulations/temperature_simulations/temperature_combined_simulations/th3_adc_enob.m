function T = th3_adc_enob(cases)
% th3_adc_enob  Sine-wave FFT test of the ADC model alone: SNR, SINAD, THD, SFDR, ENOB.

if nargin < 1, cases = {'best_case', 'nominal', 'max_error'}; end
Nfft = 16384; J = 1021; amp_dbfs = -0.5;
rows = {};
for c = 1:numel(cases)
    S = th3_scenarios(th3_config(), cases{c});
    P = S.adc; fs = 2^P.bits;
    A = adc_model('make', P);
    a = (fs / 2) * 10^(amp_dbfs / 20);
    u = fs / 2 + a * sin(2 * pi * J * (0:Nfft - 1)' / Nfft);
    r = adc_model('convert', A, u);
    x_raw = r.codes;
    x_tab = r.codes - adc_model('table', A, r.codes);        % firmware linearity table applied
    for t = 1:2
        if t == 1, x = x_raw; tag = 'raw'; else, x = x_tab; tag = 'with lin. table'; end
        m = spec(x, J, Nfft, fs);
        rows(end + 1, :) = {cases{c}, tag, m.snr, m.sinad, m.thd, m.sfdr, m.enob}; %#ok<AGROW>
        if t == 1 && S.run.make_plots
            f = figure('Name', ['ADC FFT - ' cases{c}]);
            plot((0:Nfft / 2) / Nfft, m.pdb, '-'); grid on; ylim([-160 5]);
            xlabel('frequency / sample rate'); ylabel('dBFS');
            title(sprintf('ADC sine test, %s: SNR %.1f dB, SINAD %.1f dB, ENOB %.2f bits', ...
                strrep(cases{c}, '_', ' '), m.snr, m.sinad, m.enob));
            saveas(f, sprintf('adc_enob_%s.png', cases{c}));
        end
    end
end

fprintf('\nADC sine-wave test (%d points, %d cycles, %.1f dBFS)\n', Nfft, J, amp_dbfs);
fprintf('%-18s %-16s %8s %8s %8s %8s %7s\n', 'case', '', 'SNR dB', 'SINAD', 'THD dB', 'SFDR dB', 'ENOB');
for i = 1:size(rows, 1)
    fprintf('%-18s %-16s %8.2f %8.2f %8.2f %8.2f %7.2f\n', rows{i, :});
end
fprintf('ENOB = (SINAD - 1.76) / 6.02. Datasheet: ENOB 10.8, SINAD 68 dB (typical).\n');
fid = fopen('adc_enob.csv', 'w');
fprintf(fid, 'case,correction,SNR_dB,SINAD_dB,THD_dB,SFDR_dB,ENOB\n');
for i = 1:size(rows, 1), fprintf(fid, '%s,%s,%.3f,%.3f,%.3f,%.3f,%.3f\n', rows{i, :}); end
fclose(fid);
T = rows;
end

function m = spec(x, J, N, fs)
X = fft(x(:) - mean(x)) / N;
P = abs(X(1:N / 2 + 1)).^2; P(2:end - 1) = 2 * P(2:end - 1);     % one-sided power, LSB^2
ps = P(J + 1);
h = zeros(1, 9);                                               % harmonics 2..10, folded
for k = 2:10
    b = mod(k * J, N); if b > N / 2, b = N - b; end
    h(k - 1) = b;
end
ph = sum(P(h + 1));
pn = sum(P) - P(1) - ps - ph;
m.snr = 10 * log10(ps / pn);
m.sinad = 10 * log10(ps / (pn + ph));
m.thd = 10 * log10(ph / ps);
P2 = P; P2([1 J + 1]) = 0; m.sfdr = 10 * log10(ps / max(P2));
m.enob = (m.sinad - 1.76) / 6.02;
m.pdb = 10 * log10(P / (fs / 2)^2 / 2 + 1e-30);               % relative to a full-scale sine
end
