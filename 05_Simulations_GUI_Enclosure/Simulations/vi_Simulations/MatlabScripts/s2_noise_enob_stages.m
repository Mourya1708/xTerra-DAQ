%% s2_noise_enob_stages.m  -  noise stage by stage, SNR and ENOB of both channels
% 1. Hand model: front-end noise of every resistor and of the FDA, from the circuit values.
% 2. Aliasing: noise above 1 MHz that folds into 0-200 kHz when sampling at 2 MSPS.
% 3. Stage-by-stage budget at the ADC input -> SNR, SINAD, ENOB after each stage.
% 4. ENOB of the raw 2 MSPS stream vs after the 200 kHz digital filter applied on the laptop.
% (The MCU only forwards the raw 20-bit samples; the filtering is done on the computer.)
% If your LTspice .noise exports are in data/ (noise_current.txt, noise_voltage.txt: two
% columns, frequency and V(onoise)), they are integrated here too; otherwise the LTspice
% numbers stored in daq_design_values.m are used.
close all;
d    = daq_design_values();
f    = logspace(1, log10(50e6), 1200);
Vfs  = d.Vref/sqrt(2);                       % full-scale sine at the ADC, V rms (differential)
B    = d.fband;  fs = d.fs;
kband = sqrt(B/(fs/2));                      % share of white noise (0..fs/2) that lands in 0..B
tj   = sqrt(sum(d.tj_parts.^2));
ftest = 10e3;                                % tone used for the jitter term

rule('EQUATIONS');
fprintf('  v_n   = sqrt( v_FE^2 + v_fold^2 + v_ADC^2 + v_jit^2 )            (independent sources add in power)\n');
fprintf('  SNR   = 20*log10( V_FS,rms / v_n ),   V_FS,rms = Vref/sqrt(2) = %.3f V\n', Vfs);
fprintf('  SINAD = -10*log10( 10^(-SNR/10) + 10^(THD/10) ),   THD = %.1f dBc\n', d.THD);
fprintf('  ENOB  = (SINAD - 1.76) / 6.02\n');
vlim = Vfs*sqrt( 10^(-(6.02*16+1.76)/10) - 10^(d.THD/10) );
fprintf('  16 ENOB needs SINAD >= %.2f dB  ->  noise limit v_n <= %.2f uV rms\n', 6.02*16+1.76, 1e6*vlim);

ch = 'IV';  chname = {'CURRENT','VOLTAGE'};
S = struct();
for c = 1:2
    [names, D, H0] = frontend_noise(ch(c), f, d);
    inb  = f <= B;
    vb   = sqrt(trapz(f(inb), D(:,inb).^2, 2));            % per source, in band
    tot  = sqrt(sum(D.^2, 1));                               % total density
    v50  = sqrt(trapz(f, tot.^2));
    % folding: every band k*fs +/- B lands on 0..B
    pf = 0;
    for kk = 1:floor(f(end)/fs)
        m = f >= kk*fs - B & f <= kk*fs + B;
        if nnz(m) > 1, pf = pf + trapz(f(m), tot(m).^2); end
    end
    vfold = sqrt(pf);
    rule(sprintf('%s CHANNEL: FRONT-END NOISE, HAND MODEL (0-200 kHz at the ADC input)', chname{c}));
    for r = 1:numel(names)
        fprintf('  %-34s %7.2f uV   %5.1f %%\n', names{r}, 1e6*vb(r), 100*vb(r)^2/sum(vb.^2));
    end
    fprintf('  %-34s %7.2f uV   (hand)   LTspice: %.2f uV\n', 'Front end total', 1e6*sqrt(sum(vb.^2)), 1e6*d.lts.(ch(c)).fe_band);
    fprintf('  %-34s %7.2f uV   (hand)   LTspice: %.2f uV\n', 'Folded from above 1 MHz', 1e6*vfold, 1e6*d.lts.(ch(c)).fold);
    fprintf('  %-34s %7.2f uV   (hand)   LTspice: %.2f uV\n', 'Front end 0-50 MHz', 1e6*v50, 1e6*d.lts.(ch(c)).fe_50M);
    S(c).names = names; S(c).D = D; S(c).vb = vb; S(c).fold = vfold; S(c).v50 = v50; S(c).H0 = H0;

    % optional: user's LTspice export
    fn = fullfile(fileparts(mfilename('fullpath')), 'data', sprintf('noise_%s.txt', lower(chname{c})));
    S(c).lt_fe = d.lts.(ch(c)).fe_band;  S(c).lt_fold = d.lts.(ch(c)).fold;  S(c).lt_50 = d.lts.(ch(c)).fe_50M;
    if exist(fn, 'file')
        X = dlmread(fn, '\t', 1, 0);  fl = X(:,1);  nl = X(:,2);
        m = fl <= B;  S(c).lt_fe = sqrt(trapz(fl(m), nl(m).^2));  S(c).lt_50 = sqrt(trapz(fl, nl.^2));
        pf = 0;
        for kk = 1:floor(fl(end)/fs)
            m = fl >= kk*fs - B & fl <= kk*fs + B;  if nnz(m) > 1, pf = pf + trapz(fl(m), nl(m).^2); end
        end
        S(c).lt_fold = sqrt(pf);
        fprintf('  read %s: in band %.2f uV, folded %.2f uV, 0-50 MHz %.2f uV\n', fn, 1e6*S(c).lt_fe, 1e6*S(c).lt_fold, 1e6*S(c).lt_50);
    else
        fprintf('  INPUT: no %s in data/, so the stored LTspice values [LTS] in daq_design_values.m are used\n', [lower(chname{c}) ' noise file']);
    end
end

%% ---------------- stage-by-stage budget ----------------
vADC = Vfs*10^(-d.SNR_adc/20)*kband;
vjit = 2*pi*ftest*Vfs*tj*kband;
vsh  = sqrt(4*1.380649e-23*300*d.I.Rsh)*S(1).H0/d.I.Rsh*sqrt(B);    % shunt's own thermal noise at the ADC
rule('STAGE TERMS');
fprintf('  Sensor (shunt 4kTR)  v = sqrt(4kT*Rsh)*G_I/Rsh... = sqrt(4kT*%.0e)*%.2f*sqrt(%.0f Hz) = %.3f uV  (current only)\n', d.I.Rsh, S(1).H0/d.I.Rsh, B, 1e6*vsh);
fprintf('  ADC                  v = V_FS*10^(-SNR/20)*sqrt(B/(fs/2)) = %.3f*10^(-%g/20)*sqrt(%.0fk/%.0fk) = %.2f uV\n', Vfs, d.SNR_adc, B/1e3, fs/2e3, 1e6*vADC);
fprintf('  Clock jitter         t_j = sqrt(%.2f^2 + %.2f^2 + %.2f^2) ps = %.2f ps\n', 1e12*d.tj_parts, 1e12*tj);
fprintf('                       v = 2*pi*f*V_FS*t_j*sqrt(B/(fs/2)) at f = %.0f kHz = %.3f uV\n', ftest/1e3, 1e6*vjit);

stages = {'1 Sensor','2 + Front end','3 + Folded back','4 + ADC','5 + Clock jitter'};
EN = zeros(2,5); SN = zeros(2,5); VN = zeros(2,5);
ENr = zeros(2,5); SNr = zeros(2,5); VNr = zeros(2,5);   % raw stream, before the digital filter
for c = 1:2
    sens = 0; if c == 1, sens = vsh; end
    terms = [sens, S(c).lt_fe, S(c).lt_fold, vADC, vjit];
    rule(sprintf('%s CHANNEL: NOISE BUILT UP STAGE BY STAGE (LTspice front end, 0-200 kHz)', chname{c}));
    fprintf('  %-20s %10s %12s %10s %10s %8s\n', 'stage', 'adds (uV)', 'total (uV)', 'SNR (dB)', 'SINAD', 'ENOB');
    acc = 0;
    for s = 1:5
        acc = sqrt(acc^2 + terms(s)^2);
        if acc == 0, accp = eps; else, accp = acc; end
        [sn, si, en] = enob_calc(accp, d.THD, Vfs);
        VN(c,s) = acc; SN(c,s) = sn; EN(c,s) = en;
        fprintf('  %-20s %10.3f %12.2f %10.2f %10.2f %8.2f\n', stages{s}, 1e6*terms(s), 1e6*acc, sn, si, en);
    end
    [~, si, ~] = enob_calc(acc, d.THD, Vfs);
    fprintf('  Net: v_n = %.2f uV -> SNR = 20*log10(%.3f V / %.2f uV) = %.2f dB -> SINAD = %.2f dB -> ENOB = (%.2f - 1.76)/6.02 = %.2f bits\n', ...
            1e6*acc, Vfs, 1e6*acc, SN(c,5), si, si, EN(c,5));
    fprintf('       headroom to the 16-ENOB limit: %.2f uV\n', 1e6*(vlim - acc));
    % hand-model chain for comparison
    hand = sqrt(sum(S(c).vb.^2) + S(c).fold^2 + vADC^2 + vjit^2 + sens^2);
    [~,~,eh] = enob_calc(hand, d.THD, Vfs);
    fprintf('  Same chain with the hand-model front end: v_n = %.2f uV -> ENOB = %.2f bits\n', 1e6*hand, eh);
    % ---- before the filter: raw 2 MSPS stream, every noise source counted over 0 .. fs/2 (= 0..1 MHz) ----
    vADCraw = Vfs*10^(-d.SNR_adc/20);
    % LTspice gives the front-end noise over 0-50 MHz; at 2 MSPS all of it lands in 0-1 MHz,
    % so in the raw stream the folded part is already inside this one number (stage 3 adds 0).
    termr = [sens/kband, S(c).lt_50, 0, vADCraw, vjit/kband];
    rule(sprintf('%s CHANNEL: BEFORE THE DIGITAL FILTER (raw 2 MSPS stream as it reaches the laptop, noise in 0-1 MHz)', chname{c}));
    fprintf('  front end: LTspice 0-50 MHz = %.2f uV, all of it folds into 0-1 MHz (so "folded back" is included there)\n', 1e6*S(c).lt_50);
    fprintf('  ADC over 0-1 MHz: %.3f*10^(-%g/20) = %.2f uV;  jitter over 0-1 MHz: %.3f uV\n', Vfs, d.SNR_adc, 1e6*vADCraw, 1e6*vjit/kband);
    fprintf('  %-20s %10s %12s %10s %10s %8s\n', 'stage', 'adds (uV)', 'total (uV)', 'SNR (dB)', 'SINAD', 'ENOB');
    acc = 0;
    for s_ = 1:5
        acc = sqrt(acc^2 + termr(s_)^2);
        [sn, si, en] = enob_calc(max(acc, eps), d.THD, Vfs);
        VNr(c,s_) = acc; SNr(c,s_) = sn; ENr(c,s_) = en;
        fprintf('  %-20s %10.3f %12.2f %10.2f %10.2f %8.2f\n', stages{s_}, 1e6*termr(s_), 1e6*acc, sn, si, en);
    end
    fprintf('  Before the filter: v_n = %.2f uV -> SNR %.2f dB -> ENOB %.2f bits\n', 1e6*acc, SNr(c,5), ENr(c,5));
    fprintf('  After the 200 kHz filter on the laptop: v_n = %.2f uV -> SNR %.2f dB -> ENOB %.2f bits  (gain %.2f bit)\n', 1e6*VN(c,5), SN(c,5), EN(c,5), EN(c,5) - ENr(c,5));
    fprintf('  (pure white noise would gain 10*log10(%.0f kHz/%.0f kHz)/6.02 = %.2f bit; less here because THD and the in-band\n   front-end noise are not reduced by the filter)\n', fs/2e3, B/1e3, 10*log10(fs/2/B)/6.02);
    [~,~,ec] = enob_calc(vADC, d.THD, Vfs);
    fprintf('  Ceiling (noiseless front end, ADC + THD only): ENOB %.2f\n', ec);
end
rule('IN UNITS OF THE MEASURED QUANTITY');
GI = S(1).H0;  GV = S(2).H0;
fprintf('  Current: %.2f uV / %.2f mV/A = %.3f mA rms      Voltage: %.2f uV / %.2f mV/V = %.3f mV rms\n', ...
        1e6*VN(1,5), 1e3*GI, 1e3*VN(1,5)/GI, 1e6*VN(2,5), 1e3*GV, 1e3*VN(2,5)/GV);

%% ---------------- plots ----------------
h = figure('Name','Noise density','Color','w','Position',[60 60 1000 420]);
for c = 1:2
    subplot(1,2,c);
    loglog(f, 1e9*sqrt(sum(S(c).D.^2,1)), 'k', 'LineWidth', 1.6); hold on;
    [~, ix] = sort(S(c).vb, 'descend');
    for r = ix(1:min(4,end))', loglog(f, 1e9*S(c).D(r,:), 'LineWidth', 1); end
    yl = ylim; plot([B B], yl, 'k:'); plot([fs-B fs-B], yl, 'k:');
    grid on; xlim([f(1) f(end)]); xlabel('Frequency (Hz)'); ylabel('Noise at ADC input (nV/\surdHz)');
    legend([{'total'}; S(c).names(ix(1:min(4,end)))], 'Location', 'southwest');
    title(sprintf('%s channel (hand model)', lower(chname{c})));
end
save_fig(h, 'noise_density_hand_model');

lbl = {'Sensor','+ FE','+ Fold','+ ADC','+ Jitter'};
h = figure('Name','ENOB and SNR by stage, before and after the digital filter','Color','w','Position',[60 60 1100 760]);
ttl = {'before the filter (raw 2 MSPS, 0-1 MHz)','after the 200 kHz filter (laptop)'};
EE = {ENr, EN};  SS = {SNr, SN};
for q = 1:2
    subplot(2,2,q);
    plot(2:5, EE{q}(1,2:5), '-o', 'LineWidth', 1.5); hold on; plot(2:5, EE{q}(2,2:5), '--s', 'LineWidth', 1.5);
    plot([1.5 5.5], [16 16], 'k:'); grid on; xlim([1.5 5.5]); ylim([15.3 16.9]);
    set(gca,'XTick',2:5,'XTickLabel',lbl(2:5)); ylabel('ENOB (bits)');
    legend('current','voltage','16 bits','Location','best'); title(['ENOB by stage, ' ttl{q}]);
    for c = 1:2, text(5.08, EE{q}(c,5), sprintf('%.2f', EE{q}(c,5)), 'FontSize', 9); end
    subplot(2,2,q+2);
    plot(2:5, SS{q}(1,2:5), '-o', 'LineWidth', 1.5); hold on; plot(2:5, SS{q}(2,2:5), '--s', 'LineWidth', 1.5);
    plot([1.5 5.5], 20*log10(Vfs/vlim)*[1 1], 'k:'); grid on; xlim([1.5 5.5]); ylim([94 110]);
    set(gca,'XTick',2:5,'XTickLabel',lbl(2:5)); ylabel('SNR (dB)');
    legend('current','voltage','SNR for 16 ENOB','Location','best'); title(['SNR by stage, ' ttl{q}]);
    for c = 1:2, text(5.08, SS{q}(c,5), sprintf('%.1f dB', SS{q}(c,5)), 'FontSize', 9); end
end
save_fig(h, 'enob_snr_by_stage_before_after_filter');

h = figure('Name','Noise by stage','Color','w','Position',[80 80 1000 420]);
for q = 1:2
    subplot(1,2,q); V = {VNr, VN};
    bar(1e6*V{q}'); grid on; hold on; plot([0.5 5.5], 1e6*[vlim vlim], 'k--');
    set(gca, 'XTick', 1:5, 'XTickLabel', lbl); ylim([0 50]);
    ylabel('Total noise (\muV rms)'); legend('current','voltage','16-ENOB limit','Location','northwest');
    title(['Noise by stage, ' ttl{q}]);
end
save_fig(h, 'noise_by_stage_before_after_filter');

h = figure('Name','Front-end noise sources','Color','w','Position',[100 100 1000 380]);
for c = 1:2
    subplot(1,2,c);
    share = 100*S(c).vb.^2/sum(S(c).vb.^2);
    barh(share); set(gca,'YTick',1:numel(share),'YTickLabel',S(c).names,'YDir','reverse'); grid on;
    xlabel('Share of front-end noise power (%)'); title(sprintf('%s channel', lower(chname{c})));
end
save_fig(h, 'noise_sources_share');
