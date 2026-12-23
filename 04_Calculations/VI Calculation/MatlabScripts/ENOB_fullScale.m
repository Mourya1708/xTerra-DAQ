%% daq_snr_sim.m  -  DAQ Rev G: time-domain SNR / SINAD / ENOB proof for BOTH channels
%
% Per channel it:
%   1. builds an analog noise waveform from the LTspice .noise export (10 Hz .. 50 MHz),
%   2. samples it at 2 MSPS  -> everything up to 50 MHz folds back exactly as in the real ADC,
%   3. adds the test sine at JITTERED sample instants (XO + counter + ADC aperture [+ isolator if used]),
%   4. adds the AD4630-20 noise (datasheet SNR) and 20-bit rounding,
%   5. FFT -> keeps 0..200 kHz (MCU digital filter) -> SNR, SINAD, ENOB, with a noise breakdown.
%
% LTspice (ADC models disconnected, 100 nF on VOCM):
%   current : .noise V(currentOut+,currentOut-) I_TEST1    dec 200 10 50Meg  -> export V(onoise) as noise_current.txt
%   voltage : .noise V(voltOut+,voltOut-)       VBUS_TEST1 dec 200 10 50Meg  -> export V(onoise) as noise_voltage.txt

clear; clc;

%% ================= common settings ===================================
fs      = 2e6;        % ADC sample rate
BW      = 200e3;      % MCU digital filter band
Vref    = 4.096;      % ADC full scale = +-Vref differential
nbits   = 20;
ADC_SNR = 104;        % AD4630-20 datasheet: SNR at 4.096 V reference, fin = 1 kHz, -0.5 dBFS (dB)
THD_dBc = -103.5;     % distortion figure from the design budget (added in SINAD)
N       = 2^16;       % ADC samples per run (32.8 ms)
OS      = 64;         % analog noise built at 64 x 2 MHz = 128 MHz -> covers noise up to 64 MHz (> 50 MHz export)

% ---- sampling-clock jitter (rms). Independent sources add root-sum-square ----
tj_adc  = 1.4e-12;    % AD4630-20 datasheet: aperture jitter 1.4 ps rms (typ)
tj_xo   = 1.0e-12;    % Y301 ECS-2520MV-160 phase jitter - CONFIRM on its datasheet
tj_cnt  = 0.3e-12;    % U305 74LVC161 + 22R: additive jitter estimate (logic gate) - small
tj_iso  = 0;          % CNV is made ON the island and does NOT cross U306/U307, so 0 here.
                      % (If CNV ever came through an isolator, put its jitter here, e.g. 9e-12.)
tj      = sqrt(tj_adc^2 + tj_xo^2 + tj_cnt^2 + tj_iso^2);

%% ================= channel settings ==================================
% mode 'fullscale': test sine at level_dBFS (like the datasheet, -0.5 dBFS), SNR reported re full scale
% mode 'range'    : test sine from xmin to xmax (your real signal swing)
ch(1).name  = 'Current';  ch(1).file = 'noise_current_1mOhm_3p.txt';     % LTspice run of the 1 mOhm circuit
ch(1).unit  = 'A';        ch(1).gain = 17.87e-3;  ch(1).off = 0;        % ADC volts = gain*I + off (1 mOhm x 17.87)
ch(1).mode  = 'fullscale'; ch(1).level_dBFS = -0.5;
ch(1).xmin  = -40;        ch(1).xmax = 200;       ch(1).fin = 10e3;      % used only in 'range' mode

ch(2).name  = 'Voltage';  ch(2).file = 'noise_volt_1mOhm_3p.txt';
ch(2).unit  = 'V';        ch(2).gain = 0.07016;   ch(2).off = -3.492;   % ADC volts = gain*Vbat + off
ch(2).mode  = 'range';    ch(2).level_dBFS = -0.5;
ch(2).xmin  = 0;          ch(2).xmax = 100;       ch(2).fin = 10e3;

%% ================= run =================================================
fprintf('Total sampling jitter = %.2f ps rms (ADC %.1f, XO %.1f, counter %.1f, isolator %.1f)\n\n', ...
        tj*1e12, tj_adc*1e12, tj_xo*1e12, tj_cnt*1e12, tj_iso*1e12);
figure('Name','ADC output spectra');
for c = 1:2
    rng(c);
    r = run_channel(ch(c), fs, BW, Vref, nbits, ADC_SNR, THD_dBc, N, OS, tj);
    fprintf('==== %s channel ====\n', ch(c).name);
    if strcmp(ch(c).mode,'fullscale')
        fprintf('Signal               : %.1f dBFS sine (+-%.1f %s) at %.2f kHz = %.4f V rms at ADC (full scale %.3f)\n', ...
                ch(c).level_dBFS, r.Vsig*sqrt(2)/ch(c).gain, ch(c).unit, r.fin/1e3, r.Vsig, Vref/sqrt(2));
    else
        fprintf('Signal               : %g %s to %g %s sine at %.2f kHz = %.4f V rms at ADC (full scale %.3f)\n', ...
                ch(c).xmin, ch(c).unit, ch(c).xmax, ch(c).unit, r.fin/1e3, r.Vsig, Vref/sqrt(2));
    end
    fprintf('Analog noise 0-200k  : %6.2f uV rms  (LTspice, straight in band)\n', 1e6*r.vn_direct);
    fprintf('Folded-in (to 50 MHz): %6.2f uV rms  (bands around 2, 4, 6 ... MHz)\n', 1e6*r.vn_folded);
    fprintf('ADC noise in band    : %6.2f uV rms  (datasheet %.0f dB incl. rounding)\n', 1e6*r.vn_adc, ADC_SNR);
    fprintf('Jitter noise in band : %6.2f uV rms  (%.2f ps at %.1f kHz)\n', 1e6*r.vn_jit, tj*1e12, r.fin/1e3);
    fprintf('Predicted total      : %6.2f uV rms  (root-sum-square of the four lines above)\n', 1e6*r.vn_pred);
    fprintf('Measured total (FFT) : %6.2f uV rms\n', 1e6*r.vn_meas);
    fprintf('SNR   = %.2f dB re test signal (predicted %.2f dB)\n', r.SNR, r.SNR_pred);
    if strcmp(ch(c).mode,'fullscale')
        fprintf('SNR   = %.2f dBFS (re full scale +-%.1f %s) -> used for SINAD/ENOB\n', r.SNR_FS, Vref/ch(c).gain, ch(c).unit);
    end
    fprintf('SINAD = %.2f dB   (with %.1f dBc distortion)\n', r.SINAD, THD_dBc);
    fprintf('ENOB  = %.2f bits\n\n', r.ENOB);

    subplot(2,1,c);
    semilogx(r.fbin(2:end)/1e3, 10*log10(r.P(2:end)/r.Psig)); grid on; hold on;
    xline(BW/1e3,'r--','200 kHz digital filter');
    ylabel('dBc'); ylim([-200 10]);
    title(sprintf('%s: SNR %.1f dB, SINAD %.1f dB, ENOB %.2f (0-200 kHz)', ch(c).name, r.SNR, r.SINAD, r.ENOB));
end
xlabel('Frequency (kHz)');

%% ================= functions ========================================
function r = run_channel(c, fs, BW, Vref, nbits, ADC_SNR, THD_dBc, N, OS, tj)
    % --- analog noise waveform at fsim from the LTspice density ---
    [f_lt, vn_lt] = read_ltspice(c.file);
    fsim = fs*OS;  Ns = N*OS;
    fk = (0:Ns/2)' * fsim/Ns;
    S  = interp1(log10(f_lt), vn_lt.^2, log10(max(fk,f_lt(1))), 'linear', 0);
    S(fk > f_lt(end)) = 0;  S(1) = 0;
    X  = sqrt(S*fsim*Ns/2) .* (randn(size(S)) + 1i*randn(size(S)))/sqrt(2);
    X(1) = 0;  X(end) = real(X(end));
    vnoise = real(ifft([X; conj(X(end-1:-1:2))]));
    vn_s   = vnoise(1:OS:end);                         % sampling at 2 MSPS: folding happens here
    clear X vnoise

    % --- test sine at jittered sample instants (coherent: prime number of cycles) ---
    M = round(c.fin*N/fs); while ~isprime(M), M = M+1; end
    fin = M*fs/N;
    if strcmp(c.mode,'fullscale')
        A   = Vref*10^(c.level_dBFS/20);              % e.g. -0.5 dBFS = 94.4 % of full scale
        Vdc = 0;                                      % centred, like the datasheet test
    else
        A   = (c.xmax - c.xmin)/2 * c.gain;
        Vdc = (c.xmax + c.xmin)/2 * c.gain + c.off;
    end
    tn  = (0:N-1)'/fs + tj*randn(N,1);
    x   = Vdc + A*sin(2*pi*fin*tn);

    % --- ADC: its own noise + 20-bit rounding + clipping ---
    LSB = 2*Vref/2^nbits;  Vfs = Vref/sqrt(2);
    n_adc_total = Vfs/10^(ADC_SNR/20);                 % over 0..fs/2, includes rounding
    n_adc_therm = sqrt(n_adc_total^2 - LSB^2/12);
    x = x + vn_s + n_adc_therm*randn(N,1);
    x = round(min(max(x, -Vref), Vref-LSB)/LSB)*LSB;

    % --- FFT, keep 0..BW ---
    P    = 2*abs(fft(x)/N).^2;  P = P(1:N/2+1);
    kbw  = floor(BW/(fs/N));
    Psig = P(M+1);
    nb   = setdiff(2:kbw+1, M+1);                      % skip DC (offset) and the signal bin
    Pn   = sum(P(nb)) * kbw/numel(nb);

    % --- breakdown / prediction ---
    r.vn_direct = sqrt(trapz(f_lt(f_lt<=BW), vn_lt(f_lt<=BW).^2));
    Pa = 2*abs(fft(vn_s)/N).^2;  vn_samp = sqrt(sum(Pa(2:kbw+1)));
    r.vn_folded = sqrt(max(vn_samp^2 - r.vn_direct^2, 0));
    r.vn_adc    = n_adc_total*sqrt(BW/(fs/2));
    r.vn_jit    = (A/sqrt(2))*2*pi*fin*tj*sqrt(BW/(fs/2));   % jitter noise is spread over 0..fs/2
    r.vn_pred   = sqrt(vn_samp^2 + r.vn_adc^2 + r.vn_jit^2);
    r.vn_meas   = sqrt(Pn);
    r.Vsig      = A/sqrt(2);
    r.fin       = fin;
    r.SNR       = 10*log10(Psig/Pn);
    r.SNR_FS    = 10*log10((Vref^2/2)/Pn);              % SNR referred to a full-scale sine (dBFS)
    r.SNR_pred  = 20*log10(r.Vsig/r.vn_pred);
    if strcmp(c.mode,'fullscale'), snr_use = r.SNR_FS; else, snr_use = r.SNR; end
    r.SINAD     = -10*log10(10^(-snr_use/10) + 10^(THD_dBc/10));
    r.ENOB      = (r.SINAD - 1.76)/6.02;
    r.P = P;  r.Psig = Psig;  r.fbin = (0:N/2)'*fs/N;
end

function [f, vn] = read_ltspice(file)
    L = splitlines(fileread(file)); f = []; vn = [];
    for k = 2:numel(L)
        s = strtrim(L{k}); if isempty(s), continue; end
        if contains(s,'dB')
            t = regexp(s,'([-+\deE.]+)\s+\(([-+\deE.]+)dB','tokens','once');
            f(end+1) = str2double(t{1}); vn(end+1) = 10^(str2double(t{2})/20); %#ok<AGROW>
        else
            t = sscanf(s,'%f'); f(end+1) = t(1); vn(end+1) = abs(t(2)); %#ok<AGROW>
        end
    end
    f = f(:); vn = vn(:);
end
