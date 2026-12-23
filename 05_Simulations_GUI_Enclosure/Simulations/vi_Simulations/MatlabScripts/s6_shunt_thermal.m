%% s6_shunt_thermal.m  -  shunt power, heatsink and temperature: why 1 mOhm on the Boyd heatsink
% Thermal path (steady state):  T_res = T_amb + P * (R_thi + R_pad + R_hs),   P = I^2 * R_sh
% Sources of every number are tagged:
%   [DS]  data sheet:  Isabellenhuette PBV, Boyd 530002B02500G, ADI TMP05
%   [REQ] requirement: 90 A continuous, 200 A peak for up to 100 us
%   [ASM] assumption - replace with your measured / chosen value
close all;

I_cont  = 90;          % [REQ] A continuous
I_peak  = 200;         % [REQ] A peak
t_peak  = 100e-6;      % [REQ] s peak duration
T_amb   = 40;          % [ASM] degC air inside the enclosure (25 degC also printed)
T_max   = 125;         % [DS]  PBV applicable temperature range up to +125 degC
P_rated = 10;          % [DS]  PBV power rating on a heatsink, W
R_thi   = 6;           % [DS]  PBV internal thermal resistance to its aluminium base, K/W (<6 for R < 2 mOhm)
R_tha   = 15;          % [DS]  PBV thermal resistance to ambient without heatsink, K/W (<15)
R_pad   = 0.5;         % [ASM] insulating thermal pad between PBV and heatsink, K/W (use your pad's data sheet)
R_hs_nat = 2.6;        % [DS]  Boyd 530002B02500G, natural convection, K/W
R_hs_air = 2.0;        % [DS]  Boyd 530002B02500G, forced air 300 LFM (distributor listing), K/W
TCR     = 75e-6;       % [DS]  PBV temperature coefficient for R < 10 mOhm, 1/K (20-60 degC)
E_pulse = 2;           % [DS]  PBV pulse rating: 2 J for 10 ms
T_cal   = 25;          % [DEF] calibration temperature, degC
dT_sens = 1;           % [DS]  TMP05 B grade accuracy, degC (0-70 degC)

Rsh = [5e-3 1e-3 0.625e-3];  lab = {'5 mOhm','1 mOhm (chosen)','0.625 mOhm'};
P   = I_cont^2*Rsh;
Rn  = R_thi + R_pad + R_hs_nat;   Ra = R_thi + R_pad + R_hs_air;

rule('SHUNT POWER  P = I^2 * R  at 90 A continuous');
for k = 1:3
    fprintf('  %-16s P = 90^2 x %.3f mOhm = %5.1f W   %s\n', lab{k}, 1e3*Rsh(k), P(k), tern(P(k) <= P_rated, 'within the 10 W rating', 'ABOVE the 10 W rating'));
end

rule('RESISTOR TEMPERATURE  T_res = T_amb + P * R_th,total');
fprintf('  no heatsink        R_th = %.1f K/W\n', R_tha);
fprintf('  heatsink, natural  R_th = R_thi + R_pad + R_hs = %.1f + %.1f + %.1f = %.1f K/W\n', R_thi, R_pad, R_hs_nat, Rn);
fprintf('  heatsink, fan      R_th = %.1f + %.1f + %.1f = %.1f K/W   (needs >= 300 LFM through the fins)\n\n', R_thi, R_pad, R_hs_air, Ra);
fprintf('  %-16s %8s %14s %16s %14s\n', 'shunt', 'P (W)', 'no heatsink', 'heatsink natural', 'heatsink + fan');
for k = 1:3
    fprintf('  %-16s %8.1f %11.0f C %13.0f C %13.0f C\n', lab{k}, P(k), T_amb + P(k)*R_tha, T_amb + P(k)*Rn, T_amb + P(k)*Ra);
end
fprintf('  (T_amb = %d C; limit %d C)\n', T_amb, T_max);
k = 2;
Th_nat = T_amb + P(k)*R_hs_nat;  Tr_nat = T_amb + P(k)*Rn;  Tr_air = T_amb + P(k)*Ra;
fprintf('\n  Chosen 1 mOhm, natural convection: heatsink %.0f C, resistor %.0f C -> margin %.0f K to %d C\n', Th_nat, Tr_nat, T_max - Tr_nat, T_max);
fprintf('  Chosen 1 mOhm, with fan:           resistor %.0f C -> margin %.0f K\n', Tr_air, T_max - Tr_air);
fprintf('  At T_amb = 25 C:                    resistor %.0f C (natural), %.0f C (fan)\n', 25 + P(k)*Rn, 25 + P(k)*Ra);
fprintf('  Without a heatsink: %.0f C -> not possible; the heatsink is required.\n', T_amb + P(k)*R_tha);

rule('MAXIMUM CONTINUOUS CURRENT, 1 mOhm');
Imax_P  = sqrt(P_rated/Rsh(2));
Imax_Tn = sqrt((T_max - T_amb)/(Rsh(2)*Rn));
Imax_Ta = sqrt((T_max - T_amb)/(Rsh(2)*Ra));
fprintf('  power rating:  I = sqrt(P_rated/R)                 = sqrt(%g/%g)        = %.0f A\n', P_rated, Rsh(2), Imax_P);
fprintf('  temperature:   I = sqrt((T_max-T_amb)/(R*R_th))    = sqrt(%d/(%g*%.1f)) = %.0f A natural, %.0f A with fan\n', T_max - T_amb, Rsh(2), Rn, Imax_Tn, Imax_Ta);
fprintf('  -> %.0f A continuous is covered with %.0f %% margin (natural convection)\n', I_cont, 100*(min(Imax_P, Imax_Tn)/I_cont - 1));

rule('PEAK CURRENT PULSE');
E = I_peak^2*Rsh(2)*t_peak;
fprintf('  E = I^2 * R * t = %d^2 x %g x %g s = %.1f mJ   (rating %.0f J in 10 ms: %.0fx margin)\n', I_peak, Rsh(2), t_peak, 1e3*E, E_pulse, E_pulse/E);
fprintf('  Peak power %.0f W for %.0f us: absorbed by the shunt body, no steady temperature rise.\n', I_peak^2*Rsh(2), 1e6*t_peak);

rule('ACCURACY: SHUNT TEMPERATURE COEFFICIENT');
dRn = TCR*(Tr_nat - T_cal);
fprintf('  uncorrected gain shift at %.0f C = TCR x (T - T_cal) = %.0f ppm/K x %.0f K = %.2f %%  (%.0f mA at 200 A)\n', Tr_nat, 1e6*TCR, Tr_nat - T_cal, 100*dRn, 1e3*200*dRn);
fprintf('  with TMP05 correction (+/-%d C): TCR x %d K = %.4f %%  (%.0f mA at 200 A)\n', dT_sens, dT_sens, 100*TCR*dT_sens, 1e3*200*TCR*dT_sens);
fprintf('  The TMP05 sits on the heatsink: firmware estimates T_res = T_hs + P*(R_thi + R_pad) = T_hs + %.1f K at 90 A.\n', P(k)*(R_thi + R_pad));

%% ---------------- plot ----------------
I = linspace(0, 120, 241);
h = figure('Name','Shunt thermal','Color','w','Position',[80 80 1000 400]);
subplot(1,2,1);
plot(I, T_amb + I.^2*Rsh(2)*R_tha, 'LineWidth', 1.4); hold on;
plot(I, T_amb + I.^2*Rsh(2)*Rn, 'LineWidth', 1.4);
plot(I, T_amb + I.^2*Rsh(2)*Ra, 'LineWidth', 1.4);
plot([0 120], [T_max T_max], 'k--'); plot([I_cont I_cont], [0 250], 'k:');
grid on; ylim([20 250]); xlabel('Continuous current (A)'); ylabel('Resistor temperature (\circC)');
legend('no heatsink','heatsink, natural','heatsink + fan','125 \circC limit','90 A','Location','northwest');
title(sprintf('1 m\\Omega PBV, T_{amb} = %d \\circC', T_amb));
subplot(1,2,2);
b = [T_amb + P*R_tha; T_amb + P*Rn; T_amb + P*Ra]';
bar(b); hold on; plot([0.5 3.5], [T_max T_max], 'k--'); grid on;
set(gca, 'XTick', 1:3, 'XTickLabel', {'5 m\Omega','1 m\Omega','0.625 m\Omega'}); ylim([0 700]);
ylabel('Resistor temperature at 90 A (\circC)'); legend('no heatsink','heatsink','heatsink + fan','125 \circC','Location','northeast');
title('Shunt value vs temperature at 90 A');
save_fig(h, 'shunt_thermal');
