%% s1_transfer_bandwidth.m  -  transfer functions, poles, bandwidth, range and resolution of both channels
% Solves the final front-end circuits (values in daq_design_values.m) with a nodal
% (modified nodal analysis) model, frequency by frequency, and prints the pole
% formulas with numbers filled in. Ideal FDA (open-loop gain 1e7); the LTspice
% results with the full ADA4945-1 model are printed alongside for comparison.
close all;
d  = daq_design_values();
f  = logspace(1, log10(50e6), 1500);           % 10 Hz .. 50 MHz

%% ---------------- current channel ----------------
HI = zeros(size(f));
for k = 1:numel(f), HI(k) = fe_current(f(k), d, struct('Ishunt', 1)); end   % V at ADC per A
HI0 = abs(fe_current(1, d, struct('Ishunt', 1)));
c = d.I;
G   = c.R7/(c.R1 + c.R3);
C2  = 2*c.C2d;                                   % differential cap seen by each leg = 2 x C
w0  = 1/sqrt(c.R5*c.R7*C2*c.C3);
Q   = sqrt(c.R5*c.R7*C2*c.C3) / (c.C3*(c.R5 + c.R7 + c.R5*c.R7/(c.R1 + c.R3)));
fz  = c.Rsh/(2*pi*c.Lsh);
fc1 = 1/(2*pi*(c.R1*c.R3/(c.R1 + c.R3))*2*c.C1d);
f3  = 1/(2*pi*c.R10*2*c.C5d);
f4  = 1/(2*pi*c.R36*c.C6);

rule('CURRENT CHANNEL  (1 mOhm shunt -> MFB FDA -> RC pole -> ADC input RC)');
fprintf('H_I(s) = (Rsh + s*Lsh) * 1/(1+s*tau_c) * -G/(1 + s/(w0*Q) + s^2/w0^2) * 1/(1+s*tau3) * 1/(1+s*tau4)\n\n');
fprintf('  Gain        G   = R7/(R1+R3)           = %g/(%g+%g)        = %.2f V/V\n', c.R7, c.R1, c.R3, G);
fprintf('  DC transfer     = Rsh * G              = %.0f mOhm * %.2f     = %.2f mV/A  (nodal solve: %.2f mV/A)\n', 1e3*c.Rsh, G, 1e3*c.Rsh*G, 1e3*HI0);
fprintf('  MFB pair    f0  = 1/(2*pi*sqrt(R5*R7*C2*C3))                 = %.0f kHz\n', w0/2/pi/1e3);
fprintf('              Q   = sqrt(R5*R7*C2*C3)/(C3*(R5+R7+R5*R7/(R1+R3))) = %.2f\n', Q);
fprintf('  Shunt zero  fz  = Rsh/(2*pi*Lsh)       = %.1f kHz\n', fz/1e3);
fprintf('  C1 pole     fc  = 1/(2*pi*(R1||R3)*2*C1) = %.1f kHz   (cancels the shunt zero)\n', fc1/1e3);
fprintf('  Pole 3      f3  = 1/(2*pi*R10*2*C5)    = %.0f kHz\n', f3/1e3);
fprintf('  ADC RC      f4  = 1/(2*pi*R36*C6)      = %.1f MHz\n', f4/1e6);

%% ---------------- voltage channel ----------------
HV = zeros(size(f));
for k = 1:numel(f), HV(k) = fe_voltage(f(k), d, struct('Vbus', 1)); end
HV0 = abs(fe_voltage(1, d, struct('Vbus', 1)));
v = d.V;
f3v = 1/(2*pi*v.R29*2*v.C29d);
rule('VOLTAGE CHANNEL  (4 x 4.99 kOhm || 1 nF divider + offset network -> MFB FDA -> RC pole)');
fprintf('V_ADC(s) = -G_V * H_MFB(s) * 1/(1+s*tau3) * 1/(1+s*tau4) * V_bus(s) + V_ofs\n\n');
fprintf('  Small-signal transfer G_V (nodal solve)   = %.2f mV/V\n', 1e3*HV0);
w0v = 1/sqrt(v.R19*v.R20*2*v.C18d*v.C19);
fprintf('  MFB pair    f0  = 1/(2*pi*sqrt(R19*R20*C18*C19))             = %.0f kHz\n', w0v/2/pi/1e3);
fprintf('  Pole 3      f3  = 1/(2*pi*R29*2*C29)   = %.0f kHz\n', f3v/1e3);
fprintf('  ADC RC      f4  = 1/(2*pi*R31*C30)     = %.1f MHz\n', 1/(2*pi*v.R31*v.C30)/1e6);


%% ---------------- voltage channel DC mapping (offset network) ----------------
rule('VOLTAGE CHANNEL DC MAPPING  (nodal solve with VREF into the offset network)');
vb = [0 48 100];  vo = zeros(size(vb));
for k = 1:3, vo(k) = real(fe_voltage(0, d, struct('Vbus', vb(k), 'dc', 1))); end
GV  = (vo(3) - vo(1))/(vb(3) - vb(1));  OFS = vo(1);
for k = 1:3, fprintf('  V_bus = %5.1f V  ->  V_ADC = %+7.4f V\n', vb(k), vo(k)); end
fprintf('  V_ADC = G_V * V_bus + V_ofs = %.5f * V_bus %+.4f V\n', GV, OFS);

%% ---------------- range and resolution ----------------
LSB   = 2*d.Vref/2^d.Nbits;
Vuse  = 2*(d.Vocm - d.Vswing_margin);
GI    = HI0;                                       % V per A
rule('RANGE AND RESOLUTION');
fprintf('  1 LSB            = 2*Vref/2^N              = 2*%.3f/2^%d       = %.4f uV\n', d.Vref, d.Nbits, 1e6*LSB);
fprintf('  Usable ADC input = +/-2*(Vocm - %.1f V)     = +/-2*(%.3f - %.1f) = +/-%.3f V   (FDA output limit)\n', d.Vswing_margin, d.Vocm, d.Vswing_margin, Vuse);
fprintf('  Current: full scale = +/-Vref/G_I  = +/-%.3f/%.5f = +/-%.1f A\n', d.Vref, GI, d.Vref/GI);
fprintf('           usable     = +/-%.3f/%.5f              = +/-%.1f A  (headroom over 200 A: %.0f %%)\n', Vuse, GI, Vuse/GI, 100*(Vuse/GI/200 - 1));
fprintf('           1 LSB      = %.3f uV / %.2f mV/A     = %.3f mA\n', 1e6*LSB, 1e3*GI, 1e3*LSB/GI);
fprintf('  Voltage: full scale = (+/-Vref - V_ofs)/G_V   = %.1f V to %.1f V\n', (-d.Vref - OFS)/GV, (d.Vref - OFS)/GV);
fprintf('           usable     = (+/-%.3f - V_ofs)/G_V   = %.1f V to %.1f V  (headroom over 100 V: %.1f %%)\n', Vuse, (-Vuse - OFS)/GV, (Vuse - OFS)/GV, (Vuse - OFS)/GV - 100);
fprintf('           1 LSB      = %.3f uV / %.2f mV/V     = %.4f mV\n', 1e6*LSB, 1e3*GV, 1e3*LSB/GV);
fprintf('  Rounding noise q/sqrt(12): %.2f uV at 20 bits, %.2f uV at 18 bits\n', 1e6*LSB/sqrt(12), 1e6*(2*d.Vref/2^18)/sqrt(12));

%% ---------------- read the responses ----------------
nI = abs(HI)/HI0;  nV = abs(HV)/HV0;
bw = @(n) f(find(n < 1/sqrt(2), 1));
at = @(H, H0, fx) 20*log10(abs(interp1(f, abs(H), fx))/H0);
rule('RESPONSE (nodal model)                          current      voltage    LTspice (I / V)');
fprintf('  -3 dB bandwidth                       %8.0f kHz %8.0f kHz   %.0f / %.0f kHz\n', bw(nI)/1e3, bw(nV)/1e3, d.lts.I.f3dB/1e3, d.lts.V.f3dB/1e3);
fprintf('  droop at 200 kHz (band edge)          %8.2f dB  %8.2f dB\n', at(HI,HI0,200e3), at(HV,HV0,200e3));
fprintf('  attenuation at 1.8 MHz (folds to 200k) %7.1f dB  %8.1f dB\n', at(HI,HI0,1.8e6), at(HV,HV0,1.8e6));
fprintf('  attenuation at 2.2 MHz                %8.1f dB  %8.1f dB\n', at(HI,HI0,2.2e6), at(HV,HV0,2.2e6));
fprintf('\nWhy 1.8 MHz: at fs = %.0f MSPS a tone at fs - f lands on f; fs - 200 kHz = 1.8 MHz.\n', d.fs/1e6);

%% ---------------- plots ----------------
h = figure('Name','Bandwidth','Color','w','Position',[80 80 900 650]);
subplot(2,1,1);
semilogx(f, 20*log10(nI), 'LineWidth', 1.4); hold on;
semilogx(f, 20*log10(nV), '--', 'LineWidth', 1.4);
plot([200e3 200e3], [-80 5], 'k:'); plot([1.8e6 1.8e6], [-80 5], 'k:');
plot([f(1) f(end)], [-3 -3], 'k:');
text(200e3, -70, ' 200 kHz band edge'); text(1.8e6, -70, ' 1.8 MHz (aliases to 200 kHz)');
grid on; ylim([-80 5]); xlim([f(1) f(end)]);
ylabel('Normalised gain (dB)'); legend('Current channel','Voltage channel','Location','southwest');
title(sprintf('Front-end response: -3 dB at %.0f kHz (I) and %.0f kHz (V)', bw(nI)/1e3, bw(nV)/1e3));
subplot(2,1,2);
semilogx(f, unwrap(angle(HI))*180/pi, 'LineWidth', 1.4); hold on;
semilogx(f, unwrap(angle(HV))*180/pi, '--', 'LineWidth', 1.4);
grid on; xlim([f(1) f(end)]); xlabel('Frequency (Hz)'); ylabel('Phase (deg)');
save_fig(h, 'bandwidth');

h2 = figure('Name','Band detail','Color','w','Position',[100 100 700 380]);
fz2 = linspace(1e3, 400e3, 400);
gI = arrayfun(@(x) abs(fe_current(x, d, struct('Ishunt',1)))/HI0, fz2);
gV = arrayfun(@(x) abs(fe_voltage(x, d, struct('Vbus',1)))/HV0, fz2);
plot(fz2/1e3, 20*log10(gI), 'LineWidth', 1.4); hold on; plot(fz2/1e3, 20*log10(gV), '--', 'LineWidth', 1.4);
plot([200 200], [-6 1], 'k:'); grid on; xlabel('Frequency (kHz)'); ylabel('Gain (dB)');
legend('Current','Voltage','Location','southwest'); title('Inside the band: droop up to 200 kHz');
save_fig(h2, 'bandwidth_inband');
