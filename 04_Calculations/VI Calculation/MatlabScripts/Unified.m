clear; clc; close all;

%% ========================== settings =====================================
signal_files = {
    'toAdc_1mOhm_3p_step.txt'
    'toAdc_1mOhm_3p_overshoot.txt'
    'toAdc_1mOhm_3p_ramp.txt'
};
run_tags = {'step', 'overshoot', 'ramp'};
output_dir = 'DAQ_results';
if ~exist(output_dir, 'dir'), mkdir(output_dir); end
fs = 2e6;  T = 1/fs;  nbits = 20;  Vref = 4.096;  LSB = 2*Vref/2^nbits;  BW = 200e3;
t_first = 1e-6;                     
ch(1).name = 'Current'; ch(1).unit = 'A'; ch(1).gain = 17.87e-3; ch(1).off = 0;
ch(1).noise_file = 'noise_current.txt';  ch(1).ref_uV = 0;
ch(2).name = 'Voltage'; ch(2).unit = 'V'; ch(2).gain = 0.07016;  ch(2).off = -3.492;
ch(2).noise_file = 'noise_voltage.txt';  ch(2).ref_uV = 1.4;   

use.frontend = true;  use.ref = true;  use.jitter = true;  use.adc = true;  use.quant = true;

ADC_SNR = 104;  THD_dBc = -103.5;      
t_ap = 0.7e-9;                        
tj   = sqrt(1.4e-12^2 + 1.0e-12^2 + 0.3e-12^2);
t_conv = 282e-9; t_conv_min = 264e-9; t_dsdo = 5.6e-9; t_hsdo = 1.4e-9;
t_en   = 10e-9;  t_echo = 5.6e-9;     
q_after = 9.8e-9; q_before = 19.6e-9; cs_before_busy = 25e-9; t_cssck = 9.8e-9;

t_iso = 10e-9; t_iso_min = 6e-9; t_iso_max = 15e-9; t_skew = 1.2e-9;

tick = 1/300e6; cs_start = 4; cs_low = 125; sck_start = 4; sck_half = 3; rx_low = 135;
t_su_mcu = 2e-9; t_h_mcu = 1e-9;       
sample_on = 'rising';                
fir_taps  = 31;                       

N_A = 2^16;  OS = 64;  fin_A = 10e3;

t_plot = [10e-6 11.5e-6];           
label_max = 8;

for run = 1:numel(signal_files)
    signal_file = signal_files{run};
    run_tag = run_tags{run};
    figs_before = findall(0, 'Type', 'figure');
    fprintf('\n\n==================== %s case ====================\\n', upper(run_tag));

%% ========================== 1. read the signal ===============================
[tl, sigI, sigV, ~, ~, colnames] = read_tran2(signal_file, 'zzz_none', 'zzz_none');
fprintf('Columns used from %s: %s\n', signal_file, strjoin(colnames, ' | '));
sigs = {sigI, sigV};
K = floor((tl(end) - t_first)/T);  k = (0:K-1)';  t_cnv = t_first + k*T;
rng(1);
dt_jit = tj*randn(K,1);
ts = t_cnv + t_ap + use.jitter*dt_jit;               % real sampling instants

%% ========================== 2. sample + all noise -> codes =====================
Vfs = Vref/sqrt(2);  n_adc_tot = Vfs/10^(ADC_SNR/20);  n_q = LSB/sqrt(12);
for c = 1:2
    nz = load_noise(ch(c).noise_file, BW);        
    ch(c).nz = nz;
    clean = interp1(tl, sigs{c}, ts, 'linear', 'extrap');
    fe  = use.frontend*frontend_samples(nz, ts, fs, OS, K);
    ref = use.ref*lowfreq_noise(K, fs, 72, ch(c).ref_uV*1e-6);
    adc = use.adc*sqrt(n_adc_tot^2 - n_q^2)*randn(K,1);
    x   = clean + fe + ref + adc;                
    if use.quant, code = round(x/LSB); else, code = x/LSB; end
    code = max(min(code, 2^(nbits-1)-1), -2^(nbits-1));
    ch(c).clean_ideal = interp1(tl, sigs{c}, t_cnv + t_ap);   
    ch(c).code = code;  ch(c).clip = sum(abs(code) >= 2^(nbits-1)-1);
end

%% ========================== 3. timing + bit-level read-out ======================
frame_mcu = t_cnv + t_iso;
cs_mcu_f = frame_mcu + cs_start*tick;  cs_mcu_r = cs_mcu_f + cs_low*tick;
rx_f = cs_mcu_f;  rx_r = cs_mcu_f + rx_low*tick;
ib = 0:nbits-1;
sck_mcu_r = cs_mcu_f + sck_start*tick + ib*2*sck_half*tick;  sck_mcu_f = sck_mcu_r + sck_half*tick;
cs_adc_f = cs_mcu_f + t_iso;  cs_adc_r = cs_mcu_r + t_iso;
sck_adc_r = sck_mcu_r + t_iso;  sck_adc_f = sck_mcu_f + t_iso;  busy_f = t_cnv + t_conv;
v_start = [cs_adc_f + t_en, sck_adc_f(:,1:end-1) + t_dsdo];  v_end = sck_adc_f + t_hsdo;
sco_adc_r = sck_adc_r + t_echo;  sco_adc_f = sck_adc_f + t_echo;
sco_mcu_r = sco_adc_r + t_iso;   sco_mcu_f = sco_adc_f + t_iso;
if strcmp(sample_on,'rising'), s_edge = sco_mcu_r; else, s_edge = sco_mcu_f; end
setup = s_edge - (v_start + t_iso);  hold_ = (v_end + t_iso) - s_edge;
ok_bit = (setup - t_skew >= t_su_mcu) & (hold_ - t_skew >= t_h_mcu) & (s_edge > rx_f) & (s_edge < rx_r);
w = 2.^(nbits-1:-1:0)';
for c = 1:2
    u = mod(round(ch(c).code), 2^nbits);  b = zeros(K, nbits);
    for j = 1:nbits, b(:,j) = bitget(u, nbits-j+1); end
    tx = [zeros(1,nbits); b(1:end-1,:)];      
    rx = tx;  rx(~ok_bit) = NaN;
    rc = rx*w;  rc(rc >= 2^(nbits-1)) = rc(rc >= 2^(nbits-1)) - 2^nbits;
    ch(c).tx = tx;  ch(c).rec = rc;            
    ch(c).bad = sum(rc(2:end) ~= round(ch(c).code(1:end-1)));
end

%% ========================== 4. MCU: filter + calibration ========================
t_s = t_cnv - T;                         
h = lowpass_fir(fir_taps, BW/fs);  hl = (fir_taps-1)/2 + 1;
for c = 1:2
    xr = ch(c).rec*LSB;  xr(1) = xr(2);
    xf = filt0(xr, h);
    g = ch(c).gain;  o = ch(c).off;  ch(c).g = g;  ch(c).o = o;
    ch(c).raw = (xr - o)/g;  ch(c).fil = (xf - o)/g;
    ch(c).ideal = ([ch(c).clean_ideal(1); ch(c).clean_ideal(1:end-1)] - o)/g;   % noiseless LTspice output, same sample
    q = (1+hl:K-hl)';  q = q(abs(round(ch(c).code(q-1))) < 2^(nbits-1)-1);        
    ch(c).ideal_f = filt0(ch(c).ideal, h);                                        
    ch(c).sd_raw = std(ch(c).raw(q) - ch(c).ideal(q));  ch(c).sd_fil = std(ch(c).fil(q) - ch(c).ideal_f(q));
    ch(c).nq = numel(q);  ch(c).q = q;
end

%% ========================== 5. SNR per stage (full-scale sine) ===================
names = {'1 front end (incl. folding)','2 + reference','3 + clock jitter','4 + ADC noise','5 + 20-bit rounding', ...
         '6 isolator/SPI (digital)','7 MCU 200 kHz filter','8 (no calibration)'};
for c = 1:2
    rng(20+c);
    if strcmp(ch(c).nz.type,'density'), NA = N_A; else, NA = 2^floor(log2(K)); end
    tA = (0:NA-1)'/fs;  M = round(fin_A*NA/fs); while ~isprime(M), M = M+1; end;  finA = M*fs/NA;
    sig = Vfs*sqrt(2)*sin(2*pi*finA*tA);
    parts = { use.frontend*frontend_samples(ch(c).nz, tA, fs, OS, NA), ...
              use.ref*lowfreq_noise(NA, fs, 72, ch(c).ref_uV*1e-6), ...
              use.jitter*Vfs*sqrt(2)*2*pi*finA*cos(2*pi*finA*tA).*(tj*randn(NA,1)), ...
              use.adc*sqrt(n_adc_tot^2 - n_q^2)*randn(NA,1) };
    kbw = floor(BW/(fs/NA));  x = sig;  R = nan(8,5);  add = nan(5,2);
    for s = 1:5
        if s <= 4, x = x + parts{s}; add(s,:) = band(parts{s}, kbw);
        elseif use.quant, xq = round(x/LSB)*LSB; add(s,:) = band(xq - x, kbw); x = xq; end
        nb = band(x - sig, kbw);
        snr1 = 20*log10(Vfs/nb(1));  snr2 = 20*log10(Vfs/nb(2));
        sinad = -10*log10(10^(-snr2/10) + 10^(THD_dBc/10));
        R(s,:) = [nb snr1 snr2 (sinad-1.76)/6.02];
    end
    R(6,:) = R(5,:);  R(7,:) = R(5,:);  R(7,[1 3]) = NaN;  R(8,:) = R(7,:);
    ch(c).R = R;  ch(c).add = add;  ch(c).NA = NA;
end

%% ========================== 6. print ============================================
fprintf('DAQ full model: %d samples (%.1f us), noise inputs: %s / %s\n', K, 1e6*K*T, ch(1).nz.desc, ch(2).nz.desc);
for c = 1:2
    fprintf('\n=========== %s channel ===========\n', ch(c).name);
    fprintf('Words received correctly: %d / %d   (clipped samples: %d)\n', K-1-ch(c).bad, K-1, ch(c).clip);
    fprintf('Scale: design gain %.5f V/%s, offset %+.4f V (no calibration applied - output only)\n', ch(c).g, ch(c).unit, ch(c).o);
    rr = sort([(-Vref-ch(c).o)/ch(c).g, (Vref-ch(c).o)/ch(c).g]);
    fprintf('ADC full-scale range in %s (design scale): %.1f to %.1f\n', ch(c).unit, rr(1), rr(2));
    fprintf('Noise on your waveform = reading - noiseless LTspice output (%d samples): %.3f m%s raw, %.3f m%s after filter\n', ...
            ch(c).nq, 1e3*ch(c).sd_raw, ch(c).unit, 1e3*ch(c).sd_fil, ch(c).unit);
    fsr = Vref/abs(ch(c).g)/sqrt(2);
    fprintf('   -> SNR vs full-scale sine: %.1f dB raw, %.1f dB filtered\n', 20*log10(fsr/ch(c).sd_raw), 20*log10(fsr/ch(c).sd_fil));
    fprintf('Stage-by-stage, full-scale sine (%d samples, uV rms at the ADC input):\n', ch(c).NA);
    fprintf('  %-30s %9s %9s | %9s %8s | %9s %8s %6s\n','Stage','adds 1M','adds 200k','total 1M','SNR 1M','total200k','SNR 200k','ENOB');
    for s = 1:8
        if s <= 5 && ~isnan(ch(c).add(s,1)), a = sprintf('%9.2f %9.2f', 1e6*ch(c).add(s,:)); else, a = sprintf('%9s %9s','-','-'); end
        if isnan(ch(c).R(s,1)), b1 = sprintf('%9s %8s','-','-'); else, b1 = sprintf('%9.2f %8.2f', 1e6*ch(c).R(s,1), ch(c).R(s,3)); end
        fprintf('  %-30s %s | %s | %9.2f %8.2f %6.2f\n', names{s}, a, b1, 1e6*ch(c).R(s,2), ch(c).R(s,4), ch(c).R(s,5));
    end
end
fprintf('\nTiming checks (times after CNV at the ADC):            iso %.0f ns  iso %.0f ns   limit\n', 1e9*t_iso_min, 1e9*t_iso_max);
for cc = 1:2
    d = 2*[t_iso_min t_iso_max]; d = d(cc);
    csf(cc) = cs_start*tick + d;  csr(cc) = (cs_start+cs_low)*tick + d;
    s1(cc) = (cs_start+sck_start)*tick + d;  sL(cc) = s1(cc) + (nbits-1)*2*sck_half*tick + sck_half*tick;
end
pr = @(n,v,l) fprintf('  %-50s %8.1f %9.1f   %s\n', n, v(1), v(2), l);
pr('CS falls, after the quiet zone (ns)', 1e9*csf, sprintf('>= %.1f', 1e9*q_after));
pr('CS falls, 25 ns before BUSY can fall (ns)', 1e9*csf, sprintf('<= %.1f', 1e9*(t_conv_min-cs_before_busy)));
pr('CS -> first SCK (ns)', 1e9*(s1-csf), sprintf('>= %.1f', 1e9*t_cssck));
pr('Last SCK edge (ns)', 1e9*sL, sprintf('<= %.1f', 1e9*(T-q_before)));
pr('CS rises (ns)', 1e9*csr, sprintf('<= %.1f', 1e9*(T-q_before)));
fprintf('  MCU sampling: setup min %.2f ns, hold min %.2f ns (after %.1f ns skew); RX_NSS +%.1f ns after last edge\n', ...
        1e9*(min(setup(:))-t_skew), 1e9*(min(hold_(:))-t_skew), 1e9*t_skew, 1e9*min(rx_r - s_edge(:,end)));

%% ========================== 7. plots ============================================
figure('Name','LTspice output vs MCU reconstruction','Color','w');
for c = 1:2
    subplot(2,2,2*c-1);
    plot(tl*1e6, (sigs{c}-ch(c).o)/ch(c).g, 'k-', 'LineWidth', 0.8); hold on;
    plot(t_s(2:end)*1e6, ch(c).raw(2:end), '.', 'Color', [0.85 0.4 0.1], 'MarkerSize', 5);
    plot(t_s(2:end)*1e6, ch(c).fil(2:end), '-', 'Color', [0 0.45 0.75], 'LineWidth', 1);
    grid on; ylabel(sprintf('%s (%s), design scale', ch(c).name, ch(c).unit));
    legend('LTspice output (noiseless)', 'MCU reading (all noise)', 'after 200 kHz filter', 'Location', 'best');
    title(sprintf('%s: noise %.2f m%s raw / %.2f m%s filtered', ch(c).name, 1e3*ch(c).sd_raw, ch(c).unit, 1e3*ch(c).sd_fil, ch(c).unit));
    subplot(2,2,2*c);
    e = [NaN; ch(c).raw(2:end) - ch(c).ideal(2:end)];  ef = [NaN; ch(c).fil(2:end) - ch(c).ideal_f(2:end)];
    plot(t_s*1e6, e, '.', 'Color', [0.85 0.4 0.1], 'MarkerSize', 5); hold on;
    plot(t_s*1e6, ef, '-', 'Color', [0 0.45 0.75]);
    grid on; ylabel(sprintf('reading - LTspice output (%s)', ch(c).unit));
    title(sprintf('%s: added noise sample by sample', ch(c).name));
    legend('raw','after 200 kHz filter','Location','best');
    yl = 6*ch(c).sd_raw;  if ~isnan(yl) && yl > 0, ylim([-yl yl]); end
end
xlabel('Time (\mus)');

if run == 1
kk = find(t_cnv >= t_plot(1) & t_cnv < t_plot(2))';  kk = kk(kk >= 2);  if isempty(kk), kk = 2; end
t0 = t_cnv(kk(1)) - 20e-9;  t1 = t_cnv(kk(end)) + T + 20e-9;
S = {};  L = {};
[x,y] = clk(t_cnv(kk), t_cnv(kk)+T/2, t0, t1, 0);                S{end+1} = {x,y}; L{end+1} = 'CNV (ADC)';
[x,y] = clk(t_cnv(kk), busy_f(kk), t0, t1, 0);                   S{end+1} = {x,y}; L{end+1} = 'BUSY (internal)';
[x,y] = clk(cs_adc_r(kk), cs_adc_f(kk), t0, t1, 1);              S{end+1} = {x,y}; L{end+1} = 'CS (ADC)';
[x,y] = clk(vec(sck_adc_r(kk,:)), vec(sck_adc_f(kk,:)), t0, t1, 0); S{end+1} = {x,y}; L{end+1} = 'SCK (ADC)';
[x,y] = sdo(v_start(kk,:), ch(1).tx(kk,:), cs_adc_r(kk), t0, t1);   S{end+1} = {x,y}; L{end+1} = 'SDO0 = I (ADC)';
[x,y] = sdo(v_start(kk,:), ch(2).tx(kk,:), cs_adc_r(kk), t0, t1);   S{end+1} = {x,y}; L{end+1} = 'SDO4 = V (ADC)';
[x,y] = clk(vec(sco_adc_r(kk,:)), vec(sco_adc_f(kk,:)), t0, t1, 0); S{end+1} = {x,y}; L{end+1} = 'SCKOUT (ADC)';
[x,y] = clk(frame_mcu(kk), frame_mcu(kk)+T/2, t0, t1, 0);        S{end+1} = {x,y}; L{end+1} = 'FRAME (MCU)';
[x,y] = clk(cs_mcu_r(kk), cs_mcu_f(kk), t0, t1, 1);              S{end+1} = {x,y}; L{end+1} = 'CS (MCU, PA10)';
[x,y] = clk(vec(sck_mcu_r(kk,:)), vec(sck_mcu_f(kk,:)), t0, t1, 0); S{end+1} = {x,y}; L{end+1} = 'SCK (MCU, PB3)';
[x,y] = sdo(v_start(kk,:)+t_iso, ch(1).tx(kk,:), cs_adc_r(kk)+t_iso, t0, t1); S{end+1} = {x,y}; L{end+1} = 'SDO0 (MCU)';
[x,y] = sdo(v_start(kk,:)+t_iso, ch(2).tx(kk,:), cs_adc_r(kk)+t_iso, t0, t1); S{end+1} = {x,y}; L{end+1} = 'SDO4 (MCU)';
[x,y] = clk(vec(sco_mcu_r(kk,:)), vec(sco_mcu_f(kk,:)), t0, t1, 0); S{end+1} = {x,y}; L{end+1} = 'SCKOUT (MCU)';
[x,y] = clk(rx_r(kk), rx_f(kk), t0, t1, 1);                      S{end+1} = {x,y}; L{end+1} = 'RX\_NSS (MCU, PA0)';
figure('Name','Read-out timing','Color','w','Position',[40 40 1400 800]); hold on;  n = numel(S);
for c = kk
    for tc = [t_cnv(c) t_cnv(c)+T]
        patch(1e9*([tc-q_before tc+q_after tc+q_after tc-q_before]-t0), [0 0 n*1.5+1 n*1.5+1], [1 0.85 0.85], 'EdgeColor', 'none');
    end
end
for s = 1:n
    base = (n-s)*1.5 + 0.5;  col = [0 0.35 0.75];  if s > 7, col = [0.55 0.2 0.6]; end
    plot(1e9*(S{s}{1}-t0), base + S{s}{2}, 'Color', col, 'LineWidth', 1.1);
    text(-5, base+0.4, L{s}, 'HorizontalAlignment', 'right', 'FontSize', 8);
end
if numel(kk) <= label_max
    for c = kk
        plot(1e9*(s_edge(c,:)-t0), (n-13)*1.5+1.65*ones(1,nbits), 'v', 'MarkerSize', 3, 'Color', [0.85 0.4 0]);
        text(1e9*(cs_adc_f(c)-t0), (n-5)*1.5+1.75, sprintf('I code %d', ch(1).rec(c)), 'FontSize', 7);
        text(1e9*(cs_adc_f(c)-t0), (n-6)*1.5+1.75, sprintf('V code %d', ch(2).rec(c)), 'FontSize', 7);
    end
end
xlim([0 1e9*(t1-t0)]); ylim([0 n*1.5+1]); set(gca, 'YTick', [], 'Position', [0.13 0.07 0.85 0.88]); box on;
xlabel(sprintf('Time (ns) from %.3f us  (%d cycles)', 1e6*t0, numel(kk)));
title('Read-out timing: shaded = ADC quiet zones, orange = MCU sampling edges');

end

% (3) whole run, cycle by cycle
figure('Name','Whole run','Color','w');
subplot(3,1,1); stairs(t_s*1e6, ch(1).rec); hold on; stairs(t_s*1e6, ch(2).rec); grid on;
ylabel('Received code'); legend('SDO0 current','SDO4 voltage','Location','best'); title('Codes received by the MCU');
subplot(3,1,2); plot(t_cnv*1e6, 1e9*(min(setup,[],2)-t_skew), '.-'); hold on; plot(t_cnv*1e6, 1e9*(min(hold_,[],2)-t_skew), '.-');
grid on; ylabel('Margin (ns)'); legend('worst setup','worst hold','Location','best'); title('MCU sampling margin per word');
subplot(3,1,3); e1 = [0; ch(1).rec(2:end) ~= round(ch(1).code(1:end-1))]; e2 = [0; ch(2).rec(2:end) ~= round(ch(2).code(1:end-1))];
stem(t_cnv*1e6, e1 + 2*e2, 'filled'); ylim([-0.2 3.2]); grid on;
set(gca, 'YTick', 0:3, 'YTickLabel', {'ok','I wrong','V wrong','both'}); xlabel('Time (\mus)');
title(sprintf('Wrong words: current %d, voltage %d', ch(1).bad, ch(2).bad));

if run == 1
% (4) SNR per stage
figure('Name','SNR per stage','Color','w');
for c = 1:2
    subplot(1,2,c);  v = ch(c).R([1:5 7 8], 4);
    barh(v); grid on; set(gca, 'YTick', 1:7, 'YTickLabel', {'1 front end','2 + reference','3 + jitter','4 + ADC noise','5 + 20-bit','7 after filter','8 calibrated'}, 'YDir', 'reverse', 'Position', [0.18+0.5*(c-1) 0.14 0.3 0.76]);
    xlim([min(v)-3 max(v)+3]); xlabel('SNR 0-200 kHz, full-scale sine (dB)');
    title(sprintf('%s: ENOB %.2f', ch(c).name, ch(c).R(8,5)));
end

end

% (5) spectrum of the received data (noise part) on the flat stretch
figure('Name','Noise spectrum of the received data','Color','w');
for c = 1:2
    q = ch(c).q;  if numel(q) < 8, continue; end;  e = (ch(c).raw(q) - ch(c).ideal(q))*ch(c).g;
    Nq = numel(e);  P = 2*abs(fft(e .* hann_(Nq))/sum(hann_(Nq))).^2;  fq = (0:floor(Nq/2))'*fs/Nq;
    subplot(2,1,c); plot(fq/1e3, 10*log10(P(1:numel(fq))/(Vfs^2)), '.-'); grid on;
    ylabel('dBFS per bin'); title(sprintf('%s: spectrum of the added noise in the received data (%d samples)', ch(c).name, Nq));
end
xlabel('Frequency (kHz)');


    figs_after = findall(0, 'Type', 'figure');
    new_figs = setdiff(figs_after, figs_before);
    for fi = 1:numel(new_figs)
        fh = new_figs(fi);
        fig_name = get(fh, 'Name');
        if isempty(fig_name), fig_name = sprintf('figure_%02d', fi); end
        safe_name = regexprep(fig_name, '[^a-zA-Z0-9_-]', '_');
        file_prefix = run_tag;
        if run == 1 && (contains(fig_name, 'Read-out timing') || contains(fig_name, 'SNR per stage'))
            file_prefix = 'common';
        end
        out_name = fullfile(output_dir, sprintf('%s_%s.png', file_prefix, safe_name));
        try
            exportgraphics(fh, out_name, 'Resolution', 200);
        catch
            saveas(fh, out_name);
        end
    end
    fprintf('Saved %d figures for %s case in %s\n', numel(new_figs), run_tag, output_dir);
end % end of three-case loop

%% ========================== helpers ==============================================
function v = vec(m), m = m'; v = m(:); end
function w = hann_(n), w = 0.5 - 0.5*cos(2*pi*(0:n-1)'/(n-1)); end

function nz = load_noise(file, BW)
    if ~exist(file, 'file')
        warning('%s not found: using a flat 20 nV/sqrt(Hz) estimate rolled off at 280 kHz', file);
        f = logspace(1, log10(50e6), 2000)';  nz.type = 'density';  nz.f = f;
        nz.vn = sqrt((20e-9./sqrt(1+(f/280e3).^6)).^2 + (0.6e-9./sqrt(1+(f/10e6).^2)).^2);
        nz.desc = 'estimate';  return
    end
    L = regexp(fileread(file), '\r?\n', 'split');  hdr = lower(strtrim(L{1}));
    if strncmp(hdr, 'freq', 4)
        f = []; v = [];
        for k = 2:numel(L)
            s = strtrim(L{k}); if isempty(s), continue; end
            if ~isempty(strfind(s, 'dB'))
                t = regexp(s, '([-+\deE.]+)\s+\(([-+\deE.]+)dB', 'tokens', 'once');
                f(end+1) = str2double(t{1}); v(end+1) = 10^(str2double(t{2})/20); %#ok<AGROW>
            else
                t = sscanf(s, '%f'); f(end+1) = t(1); v(end+1) = abs(t(2)); %#ok<AGROW>
            end
        end
        nz.type = 'density';  nz.f = f(:);  nz.vn = v(:);
        nz.desc = sprintf('%s (.noise, %.3g uV in 0-200 kHz)', file, 1e6*sqrt(trapz(nz.f(nz.f<=BW), nz.vn(nz.f<=BW).^2)));
    else
        names = regexp(hdr, '\s+', 'split');
        d = sscanf(strjoin(L(2:end), ' '), '%f');  d = reshape(d, numel(names), [])';
        [t, iu] = unique(d(:,1));  d = d(iu,:);
        if size(d,2) >= 3, v = d(:,2) - d(:,3); else, v = d(:,2); end   % 2 single-ended columns -> difference
        nz.type = 'waveform';  nz.t = t;  nz.v = v - mean(v);
        nz.desc = sprintf('%s (.tran noise, %.3g uV rms)', file, 1e6*std(nz.v));
    end
end

function v = frontend_samples(nz, ts, fs, OS, K)
    if strcmp(nz.type, 'waveform')
        if ts(end) > nz.t(end), warning('noise waveform is shorter than the signal run: it is repeated'); end
        tt = mod(ts - nz.t(1), nz.t(end) - nz.t(1)) + nz.t(1);
        v = interp1(nz.t, nz.v, tt, 'linear', 0);
        return
    end
    N = 2^nextpow2(max(K, 1024));  fsim = fs*OS;  Ns = N*OS;  fk = (0:Ns/2)'*fsim/Ns;
    S = interp1(log10(nz.f), nz.vn.^2, log10(max(fk, nz.f(1))), 'linear', 0);  S(fk > nz.f(end)) = 0;  S(1) = 0;
    X = sqrt(S*fsim*Ns/2) .* (randn(size(S)) + 1i*randn(size(S)))/sqrt(2);  X(1) = 0;  X(end) = real(X(end));
    wv = real(ifft([X; conj(X(end-1:-1:2))]));  v = wv(1:OS:end);  v = v(1:K);   % sampled at 2 MSPS -> folded
end

function v = lowfreq_noise(N, fs, fc, rms_target)
    if rms_target <= 0, v = zeros(N,1); return; end
    a = exp(-2*pi*fc/fs);  v = filter(1-a, [1 -a], randn(N,1));  v = (v - mean(v))/std(v)*rms_target;
end

function r = band(x, kbw)
    N = numel(x);  P = 2*abs(fft(x)/N).^2;  P = P(1:floor(N/2)+1);
    r = [sqrt(sum(P(2:end))) sqrt(sum(P(2:kbw+1)))];
end

function h = lowpass_fir(Lh, fcn)
    n = (0:Lh-1)' - (Lh-1)/2;  h = 2*fcn*ones(Lh,1);  k = n ~= 0;
    h(k) = sin(2*pi*fcn*n(k))./(pi*n(k));  h = h .* (0.54 - 0.46*cos(2*pi*(0:Lh-1)'/(Lh-1)));  h = h/sum(h);
end

function y = filt0(x, h)
    Lh = numel(h);  xp = [repmat(x(1),Lh,1); x; repmat(x(end),Lh,1)];
    y = conv(xp, h, 'same');  y = y(Lh+1:end-Lh);
end

function [x, y] = clk(tr, tf, t0, t1, lvl)
    e = [tr(:) ones(numel(tr),1); tf(:) zeros(numel(tf),1)];  e = sortrows(e(e(:,1)>=t0 & e(:,1)<=t1,:), 1);
    x = t0; y = lvl;
    for i = 1:size(e,1), x(end+1) = e(i,1); y(end+1) = lvl; lvl = e(i,2); x(end+1) = e(i,1); y(end+1) = lvl; end %#ok<AGROW>
    x(end+1) = t1; y(end+1) = lvl;
end

function [x, y] = sdo(vs, bits, toff, t0, t1)
    x = t0; y = 0.5;
    for r = 1:size(bits,1)
        for b = 1:size(bits,2), x(end+1) = vs(r,b); y(end+1) = y(end); x(end+1) = vs(r,b); y(end+1) = bits(r,b); end %#ok<AGROW>
        x(end+1) = toff(r); y(end+1) = y(end); x(end+1) = toff(r); y(end+1) = 0.5; %#ok<AGROW>
    end
    x(end+1) = t1; y(end+1) = 0.5;  m = x >= t0 & x <= t1;  x = x(m); y = y(m);
end

function [g, o, ok, xs, info, bad] = autocal(ts, v, tl, stim, t_settle, g0, o0)
    K = numel(ts);  ok = false(K,1);  xs = nan(K,1);  bad = false(K,1);
    if isempty(stim)
        g = g0; o = o0; info = 'NO stimulus column found - design gain/offset used (export I(I_TEST1) / V(VBUS+))'; return
    end
    xs  = interp1(tl, stim, ts, 'linear', 'extrap');
    tol = 1e-4*max(max(stim) - min(stim), 1e-9);
    for i = 1:K
        idx = tl >= ts(i) - t_settle & tl <= ts(i);
        ok(i) = any(idx) && (max(stim(idx)) - min(stim(idx)) <= tol) && ~isnan(v(i));
    end
    steady = ok;
    lv = round(xs/tol);  L = unique(lv(steady));  xm = zeros(numel(L),1);  vm = xm;
    for j = 1:numel(L), m = steady & lv == L(j); xm(j) = mean(xs(m)); vm(j) = median(v(m)); end
    if numel(L) >= 2, p = [xm ones(numel(L),1)] \ vm; g = p(1); o = p(2); else, g = g0; o = vm(1) - g*xm(1); end
    for it = 1:3
        r = v - (g*xs + o);
        s = 1.4826*median(abs(r(steady)));  thr = max(6*s, 10*7.8125e-6);
        ok = steady & abs(r) <= thr;
        if sum(ok) < 2, ok = steady; break; end
        if numel(unique(lv(ok))) >= 2, p = [xs(ok) ones(sum(ok),1)] \ v(ok); g = p(1); o = p(2);
        else, o = mean(v(ok) - g*xs(ok)); end
    end
    bad = steady & ~ok;
    info = sprintf('fitted on %d steady samples, %d input levels', sum(ok), numel(unique(lv(ok))));
    if numel(unique(lv(ok))) < 2, info = [info ' (only one level: design gain kept, offset fitted)']; end
    if any(bad)
        tb = ts(bad);
        info = sprintf('%s; %d steady samples DISAGREE with the stimulus (%.1f-%.1f us): circuit output not matching its input there', ...
                       info, sum(bad), 1e6*min(tb), 1e6*max(tb));
    end
end

function [t, vI, vV, sI, sV, names] = read_tran2(file, pI, pV)
    L = regexp(fileread(file), '\r?\n', 'split');  names = regexp(lower(strtrim(L{1})), '\s+', 'split');
    d = sscanf(strjoin(L(2:end), ' '), '%f');  d = reshape(d, numel(names), [])';
    has = @(p) ~cellfun(@isempty, regexp(names, p));
    isI = has('currentout');  isV = has('voltout');
    if sum(isI) >= 2 && any(has('currentout-\)'))
        vI = d(:, find(has('currentout\+\)'),1)) - d(:, find(has('currentout-\)'),1));
    else
        vI = d(:, find(isI,1));
    end
    if sum(isV) >= 2 && any(has('voltout-\)'))
        vV = d(:, find(has('voltout\+\)'),1)) - d(:, find(has('voltout-\)'),1));
    else
        vV = d(:, find(isV,1));
    end
    sI = []; sV = [];
    if ~any(has(pI))
        cI = find(has('^i[a-z]*\('));
        if ~isempty(cI), pI = ['^' regexptranslate('escape', names{cI(1)}) '$']; end
    end
    if ~any(has(pV))
        cV = find(has('^v\(') & ~isI & ~isV);
        pref = cV(~cellfun(@isempty, regexp(names(cV), 'vbus|bat|vin|vb')));
        if ~isempty(pref), cV = pref; end
        if ~isempty(cV), pV = ['^' regexptranslate('escape', names{cV(1)}) '$']; end
    end
    if nargin >= 2 && any(has(pI)), sI = d(:, find(has(pI),1)); end
    if nargin >= 3 && any(has(pV))
        cols = find(has(pV));
        if numel(cols) >= 2 && any(has('vbus-')), sV = d(:, find(has('vbus\+'),1)) - d(:, find(has('vbus-'),1));
        else, sV = d(:, cols(1)); end
    end
    [t, iu] = unique(d(:,1));  vI = vI(iu);  vV = vV(iu);
    if ~isempty(sI), sI = sI(iu); end
    if ~isempty(sV), sV = sV(iu); end
end
