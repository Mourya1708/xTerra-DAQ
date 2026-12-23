%% s3_enob_vs_frequency.m  -  SNR and ENOB across 1-200 kHz, BEFORE and AFTER the 200 kHz digital filter (run on the laptop)
% For an input sine at frequency f that would be full scale at DC:
%   signal at the ADC = V_FS,rms * |H(f)|/|H(0)|          (filter droop, from the nodal circuit model)
% BEFORE the filter (raw 2 MSPS stream, every noise source counted over 0..fs/2 = 0..1 MHz):
%   v_n(f) = sqrt( v_FE,0-50MHz^2 + v_ADC,0-1MHz^2 + v_jit,0-1MHz(f)^2 )
%   (at 2 MSPS all front-end noise up to 50 MHz folds into 0..1 MHz, so the LTspice 0-50 MHz
%    integral already contains the folded part)
% AFTER the 200 kHz digital filter on the laptop (only 0..200 kHz kept):
%   v_n(f) = sqrt( v_FE,0-200kHz^2 + v_fold^2 + v_ADC,0-200kHz^2 + v_jit,0-200kHz(f)^2 )
% Jitter: v_jit = 2*pi*f * V_FS,rms * t_j * sqrt(band/(fs/2))  (grows with f)
% Inputs: front-end and folded noise = your LTspice results [LTS] in daq_design_values.m;
%         ADC SNR, t_j = data sheet [DS]; droop = calculated from the circuit values [SCH].
close all;
d    = daq_design_values();
Vfs  = d.Vref/sqrt(2);  B = d.fband;  fs = d.fs;  kband = sqrt(B/(fs/2));
tj   = sqrt(sum(d.tj_parts.^2));
vADCa = Vfs*10^(-d.SNR_adc/20)*kband;          % after:  0-200 kHz
vADCb = Vfs*10^(-d.SNR_adc/20);                % before: 0-1 MHz
fx   = [1e3 2e3 5e3 10e3 20e3 50e3 100e3 150e3 200e3];
ff   = linspace(1e3, 200e3, 200);
H0I  = abs(fe_current(1, d, struct('Ishunt',1)));
H0V  = abs(fe_voltage(1, d, struct('Vbus',1)));
gI   = @(x) abs(fe_current(x, d, struct('Ishunt',1)))/H0I;
gV   = @(x) abs(fe_voltage(x, d, struct('Vbus',1)))/H0V;
% noise that does not depend on f: rows = before/after, columns = current/voltage
nfix = [sqrt(d.lts.I.fe_50M^2 + vADCb^2),                      sqrt(d.lts.V.fe_50M^2 + vADCb^2);
        sqrt(d.lts.I.fe_band^2 + d.lts.I.fold^2 + vADCa^2),    sqrt(d.lts.V.fe_band^2 + d.lts.V.fold^2 + vADCa^2)];
kj   = [1, kband];                             % jitter share: whole 0-1 MHz before, 200 kHz after
when = {'BEFORE the digital filter (raw 2 MSPS, 0-1 MHz)', 'AFTER the 200 kHz filter on the laptop'};

for w = 1:2
    rule(['ENOB ACROSS THE BAND, ' when{w}]);
    fprintf('  SNR(f) = 20*log10( V_FS*|H(f)/H(0)| / sqrt(v_fixed^2 + v_jit(f)^2) ),  ENOB = (SINAD - 1.76)/6.02\n');
    fprintf('  v_fixed: current %.2f uV, voltage %.2f uV;  t_j = %.2f ps;  THD = %.1f dBc\n\n', 1e6*nfix(w,:), 1e12*tj, d.THD);
    fprintf('  %8s | %9s %9s %8s %7s | %9s %8s %7s\n', 'f (kHz)', 'droop I', 'jitter', 'SNR I', 'ENOB I', 'droop V', 'SNR V', 'ENOB V');
    for x = fx
        vj = 2*pi*x*Vfs*tj*kj(w);
        [sI,~,eI] = enob_calc(sqrt(nfix(w,1)^2 + vj^2)/gI(x), d.THD, Vfs);
        [sV,~,eV] = enob_calc(sqrt(nfix(w,2)^2 + vj^2)/gV(x), d.THD, Vfs);
        fprintf('  %8.0f | %7.2f dB %6.2f uV %8.2f %7.2f | %7.2f dB %8.2f %7.2f\n', x/1e3, 20*log10(gI(x)), 1e6*vj, sI, eI, 20*log10(gV(x)), sV, eV);
    end
end

E = zeros(2,2,numel(ff)); S = E;                % (before/after, I/V, f)
for k = 1:numel(ff)
    g = [gI(ff(k)), gV(ff(k))];
    for w = 1:2
        vj = 2*pi*ff(k)*Vfs*tj*kj(w);
        for c = 1:2
            [S(w,c,k),~,E(w,c,k)] = enob_calc(sqrt(nfix(w,c)^2 + vj^2)/g(c), d.THD, Vfs);
        end
    end
end
rule('SUMMARY');
nm = {'current','voltage'};
for c = 1:2
    ea = squeeze(E(2,c,:));  eb = squeeze(E(1,c,:));
    i16 = find(ea < 16, 1);
    if isempty(i16), s16 = 'above 16 bits over the whole band';
    else, s16 = sprintf('at or above 16 bits up to %.0f kHz', ff(i16-1)/1e3); end
    fprintf('  %s after the filter: %.2f bits at 1 kHz, %.2f bits at 200 kHz, %s\n', nm{c}, ea(1), ea(end), s16);
    fprintf('  %s before the filter: %.2f bits at 1 kHz, %.2f bits at 200 kHz (filter gain %.2f bit at 1 kHz)\n', nm{c}, eb(1), eb(end), ea(1) - eb(1));
end

h = figure('Name','ENOB and SNR vs frequency, before and after the digital filter','Color','w','Position',[60 60 1100 760]);
ttl = {'before the filter (raw 2 MSPS)', 'after the 200 kHz filter (laptop)'};
for w = 1:2
    subplot(2,2,w);
    plot(ff/1e3, squeeze(E(w,1,:)), 'LineWidth', 1.6); hold on; plot(ff/1e3, squeeze(E(w,2,:)), '--', 'LineWidth', 1.6);
    plot([0 200], [16 16], 'k:'); grid on; ylim([15.2 17.0]);
    xlabel('Input frequency (kHz)'); ylabel('ENOB (bits)'); title(['ENOB vs frequency, ' ttl{w}]);
    legend('current','voltage','16 bits','Location','best');
    subplot(2,2,w+2);
    plot(ff/1e3, squeeze(S(w,1,:)), 'LineWidth', 1.6); hold on; plot(ff/1e3, squeeze(S(w,2,:)), '--', 'LineWidth', 1.6);
    grid on; ylim([94 108]); xlabel('Input frequency (kHz)'); ylabel('SNR (dB)'); title(['SNR vs frequency, ' ttl{w}]);
    legend('current','voltage','Location','best');
end
save_fig(h, 'enob_snr_vs_frequency_before_after_filter');
