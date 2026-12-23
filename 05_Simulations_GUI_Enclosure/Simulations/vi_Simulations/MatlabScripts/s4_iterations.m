%% s4_iterations.m  -  noise, SNR and ENOB of the design iterations side by side
% Inputs per variant (daq_design_values.m, d.iter): LTspice front-end and folded noise
% of the current channel and total noise of the voltage channel, all 0-200 kHz at the ADC.
% The ADC and jitter terms are the same for every variant; this script recomputes the
% totals, SNR, SINAD and ENOB with the same equations as s2.
% All ENOB here is AFTER the 200 kHz digital filter on the laptop (noise in 0-200 kHz). The BEFORE-filter value needs
% each variant's 0-50 MHz front-end noise; only the final variant's was recorded (42.07 uV), so the
% before-filter ENOB is computed for the final variant only. Add d.iter.I_fe50M to compute the rest.
close all;
d    = daq_design_values();  it = d.iter;
Vfs  = d.Vref/sqrt(2);  kband = sqrt(d.fband/(d.fs/2));
vADC = Vfs*10^(-d.SNR_adc/20)*kband;
vjit = 2*pi*10e3*Vfs*sqrt(sum(d.tj_parts.^2))*kband;
n    = numel(it.name);
Itot = sqrt(it.I_fe.^2 + it.I_fold.^2 + vADC^2 + vjit^2);
[SI,~,EI] = enob_calc(Itot, d.THD, Vfs);
[SV,~,EV] = enob_calc(it.V_tot, d.THD, Vfs);
Ploss = 90^2*it.Rsh;  Vsig = 200*it.Rsh;

rule('ITERATIONS, AFTER THE 200 kHz DIGITAL FILTER (laptop)  (current: front end / folded / ADC / jitter -> total; full-scale ENOB)');
fprintf('  %-22s %6s %7s %7s %6s %6s %8s %8s %7s %8s %7s %9s\n', 'variant', 'FE', 'fold', 'ADC', 'jit', 'total', 'SNR I', 'ENOB I', 'V tot', 'SNR V', 'ENOB V', 'shunt@90A');
for k = 1:n
    fprintf('  %-22s %6.2f %7.2f %7.2f %6.2f %6.2f %8.2f %8.2f %7.2f %8.2f %7.2f %7.1f W\n', it.name{k}, ...
        1e6*it.I_fe(k), 1e6*it.I_fold(k), 1e6*vADC, 1e6*vjit, 1e6*Itot(k), SI(k), EI(k), 1e6*it.V_tot(k), SV(k), EV(k), Ploss(k));
end
fprintf('  (noise in uV rms, SNR in dB, ENOB in bits)\n');
rule('BEFORE THE DIGITAL FILTER (raw 2 MSPS stream)');
if isfield(it, 'I_fe50M')
    for k = 1:n
        raw = sqrt(it.I_fe50M(k)^2 + (Vfs*10^(-d.SNR_adc/20))^2);
        [sr,~,er] = enob_calc(raw, d.THD, Vfs);
        fprintf('  %-22s v_n = %.2f uV  SNR %.2f dB  ENOB %.2f bits\n', it.name{k}, 1e6*raw, sr, er);
    end
else
    raw = sqrt(d.lts.I.fe_50M^2 + (Vfs*10^(-d.SNR_adc/20))^2);
    [sr,~,er] = enob_calc(raw, d.THD, Vfs);
    fprintf('  %-22s v_n = sqrt(%.2f^2 + %.2f^2) = %.2f uV  SNR %.2f dB  ENOB %.2f bits\n', it.name{it.final}, ...
            1e6*d.lts.I.fe_50M, 1e6*Vfs*10^(-d.SNR_adc/20), 1e6*raw, sr, er);
    fprintf('  Other variants: not computed - their 0-50 MHz front-end noise was not recorded.\n');
    fprintf('  Add d.iter.I_fe50M (one value per variant, from LTspice .noise to 50 MHz) to compute them.\n');
end
rule('WHY THE NUMBERS MOVE');
fprintf('  Shunt 5 -> 1 mOhm: signal at 200 A falls %.1f V -> %.1f V, so the gain rises %.0fx; front-end noise %.2f -> %.2f uV (x%.1f);\n', ...
        Vsig(1), Vsig(3), Vsig(1)/Vsig(3), 1e6*it.I_fe(1), 1e6*it.I_fe(3), it.I_fe(3)/it.I_fe(1));
fprintf('                     ENOB %.2f -> %.2f bits (-%.2f bit) for %.1f W -> %.1f W in the shunt (P = I^2 R at 90 A).\n', EI(1), EI(3), EI(1)-EI(3), Ploss(1), Ploss(3));
fprintf('  3rd -> 4th order (1 mOhm): front end %.2f -> %.2f uV, folded %.2f -> %.2f uV: total %.2f -> %.2f uV, ENOB %.2f -> %.2f.\n', ...
        1e6*it.I_fe(3), 1e6*it.I_fe(4), 1e6*it.I_fold(3), 1e6*it.I_fold(4), 1e6*Itot(3), 1e6*Itot(4), EI(3), EI(4));
fprintf('  Only "%s" keeps both channels above 16 ENOB with a shunt loss a 10 W shunt can carry.\n', it.name{it.final});
% same circuit measured against the -40..200 A test sine (1.517 V rms at the ADC)
Vt = 1.517;  [~,~,Et] = enob_calc(Itot(it.final), d.THD, Vt);
fprintf('  Yardstick: the final circuit against the -40..200 A test sine (%.3f V rms, %.1f dBFS) gives %.2f bits,\n', Vt, 20*log10(Vt/Vfs), Et);
fprintf('             against a full-scale sine %.2f bits: same noise, different reference.\n', EI(it.final));

%% ---------------- plots ----------------
h = figure('Name','Iterations','Color','w','Position',[60 60 1150 380]);
subplot(1,3,1);
bar(1e6*[it.I_fe' it.I_fold' vADC*ones(n,1)]); hold on;
plot(1:n, 1e6*Itot, 'kd', 'MarkerSize', 7, 'MarkerFaceColor', 'k');
plot([0.5 n+0.5], [30.5 30.5], 'k--'); grid on;
set(gca,'XTick',1:n,'XTickLabel',{'3rd 5m','4th 5m','3rd 1m','4th 1m'});
ylabel('Current noise, 0-200 kHz (\muV rms)'); legend('front end','folded','ADC','total','16-ENOB limit','Location','northwest');
title('Noise per variant');
subplot(1,3,2);
bar([SI' SV']); grid on; ylim([94 113]);
set(gca,'XTick',1:n,'XTickLabel',{'3rd 5m','4th 5m','3rd 1m','4th 1m'});
ylabel('SNR (dB)'); legend('current','voltage','Location','north','Orientation','horizontal'); title('SNR per variant (after the filter)');
subplot(1,3,3);
plot(1:n, EI, '-o', 'LineWidth', 1.4); hold on; plot(1:n, EV, '--s', 'LineWidth', 1.4);
plot([0.5 n+0.5], [16 16], 'k:'); grid on; xlim([0.5 n+0.5]);
set(gca,'XTick',1:n,'XTickLabel',{'3rd 5m','4th 5m','3rd 1m','4th 1m'});
ylabel('ENOB (bits)'); legend('current','voltage','16 bits','Location','southwest'); title('ENOB per variant (after the filter)');
save_fig(h, 'iterations');
