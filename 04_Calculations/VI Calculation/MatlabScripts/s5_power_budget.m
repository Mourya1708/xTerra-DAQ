%% s5_power_budget.m  -  power drawn from USB 5 V by the sensing chain, stage by stage
% Loads on each rail (data sheet or schematic; lines marked EST are estimates to replace
% with measured values), then the LDO losses, the isolated converter and the MCU-side isolators.
% Equations:
%   P_load   = V_rail * I_load
%   P_LDO    = (V_raw - V_out) * I_load + V_raw * I_q          (linear regulator loss)
%   P_conv   = V_raw * (I_in,5V + I_in,1V8) / eta               (isolated push-pull + transformer)
%   P_USB    = P_conv + P_3V3 (MCU-side isolators)
% Isolator currents are interpolated in the ISO6041 data-sheet table at the real SPI activity.
close all;
%% ---------------- settings ----------------
P_afe = 0.080;                 % W, front end (both ADA4945-1 stages + networks) from LTspice
fs    = 2e6;                   % samples/s
nSCK  = 20;                    % SCK pulses per frame
fSCK  = 50e6;                  % Hz
Vraw  = 6.1;                   % V into the LDOs (isolated rail)
eta   = [0.80 0.70];           % SN6505B+T301+diodes efficiency  [typ worst]  EST
Iq45  = [2.2e-3 2.8e-3];       % LT3045 quiescent + SET          EST
Iq42  = [2.0e-3 2.6e-3];       % LT3042 quiescent + SET          EST

%% ---------------- ISO6041 datasheet table (mA, larger of the two sides) ----------------
%            DC typ  DC max  100M typ 100M max
iso18 = [0.94 1.30 6.2 7.30];  % 1.8 V side (island)
iso33 = [0.97 1.34 6.8 8.27];  % 3.3 V side (MCU)

% equivalent data rate per channel (Mbps).  A square clock at f = 2f Mbps.
% average over a frame: SCK active 20 cycles every 500 ns -> 40 MHz average -> 80 Mbps
r_SCK   = 2*nSCK*fs/1e6;          % 80
r_CS    = 2*fs/1e6;               % 4   (one pulse per sample)
r_FRAME = 2*fs/1e6;               % 4
r_SDO   = nSCK*fs/1e6/2;          % 20  (random data toggles on half the bits)
r_SCKO  = r_SCK;                  % echo clock
U306 = r_SCK + r_CS + r_FRAME + 0;     % SCK, CS, FRAME, SDI(idle)
U307 = 2*r_SDO + r_SCKO + 0;           % SDO0, SDO4, SCKOUT, RST(idle)
isoI = @(t, rate) t([1 2]) + (t([3 4]) - t([1 2])) * rate/(4*100);   % 4 channels in the table row

%% ---------------- loads: [typ max] amps ----------------
% +5V_ISO
A5 = {
 'AD4630-20 VDD_5V',          [2.7 3.2]*1e-3,          'datasheet'
 'ADR4540 quiescent',         [0.7 0.95]*1e-3,         'EST'
 'VOCM divider 2k+2k',        [1 1]*4.096/4e3,          'schematic'
 'VREF_OFS network',          [1 1]*4.096/4.09e3,       'schematic (approx)'
 'TMP05',                     [0.37 0.5]*1e-3,         'EST'
};
% +1V8_ISO
A18 = {
 'AD4630-20 VDD_1.8V',        [8.2 11.2]*1e-3,         'datasheet'
 'AD4630-20 VIO (1 lane)',    [0.6 0.6]*1e-3,          'datasheet typ (max not given)'
 'XO 16 MHz ECS-2520MV',      [3 5]*1e-3,              'EST'
 '74LVC161 + CNV drive',      [1 2]*1e-3,              'EST'
 'U306 ISO6041 island side',  isoI(iso18,U306)*1e-3,   sprintf('table, %.0f Mbps total', U306)
 'U307 ISO6041 island side',  isoI(iso18,U307)*1e-3,   sprintf('table, %.0f Mbps total', U307)
};
% +3V3 MCU side (comes from the MCU board, not the isolated supply)
A33 = {
 'U306 ISO6041 MCU side',     isoI(iso33,U306)*1e-3,   sprintf('table, %.0f Mbps total', U306)
 'U307 ISO6041 MCU side',     isoI(iso33,U307)*1e-3,   sprintf('table, %.0f Mbps total', U307)
};

I5  = sum(cell2mat(A5(:,2)),1);   I5  = I5  + P_afe/5;      % front end added on +5V
I18 = sum(cell2mat(A18(:,2)),1);
I33 = sum(cell2mat(A33(:,2)),1);
P5 = 5*I5;  P18 = 1.8*I18;  P33 = 3.3*I33;

Iin5  = I5  + Iq45;   L5  = Vraw*Iin5  - P5;      % LDO heat
Iin18 = I18 + Iq42;   L18 = Vraw*Iin18 - P18;
Praw  = Vraw*(Iin5 + Iin18);
Pusb  = Praw ./ eta;  Liso = Pusb - Praw;

%% ---------------- print ----------------
pr = @(A,V) cellfun(@(n,i,s) fprintf('  %-28s %6.2f %6.2f mA  %6.1f %6.1f mW   %s\n', n, 1e3*i, 1e3*V*i, s), ...
                    A(:,1), A(:,2), A(:,3));
fprintf('Isolator activity: U306 %.0f Mbps, U307 %.0f Mbps (sum of 4 channels)\n\n', U306, U307);
fprintf('                                 typ    max          typ    max\n');
fprintf('+5V_ISO\n');
fprintf('  %-28s %6.2f %6.2f mA  %6.1f %6.1f mW   %s\n','Analog front end',1e3*P_afe/5*[1 1],1e3*P_afe*[1 1],'LTspice');
for k=1:size(A5,1),  i=A5{k,2};  fprintf('  %-28s %6.2f %6.2f mA  %6.1f %6.1f mW   %s\n',A5{k,1},1e3*i,5e3*i,A5{k,3}); end
fprintf('+1V8_ISO\n');
for k=1:size(A18,1), i=A18{k,2}; fprintf('  %-28s %6.2f %6.2f mA  %6.1f %6.1f mW   %s\n',A18{k,1},1e3*i,1.8e3*i,A18{k,3}); end
fprintf('+3V3 (MCU side)\n');
for k=1:size(A33,1), i=A33{k,2}; fprintf('  %-28s %6.2f %6.2f mA  %6.1f %6.1f mW   %s\n',A33{k,1},1e3*i,3.3e3*i,A33{k,3}); end

fprintf('\n%-34s %8s %8s\n','Summary (mW)','typ','max');
row = @(n,v) fprintf('%-34s %8.1f %8.1f\n', n, 1e3*v(1), 1e3*v(2));
row('Front end', P_afe*[1 1]);
row('ADC section on +5V_ISO', P5 - P_afe);
row('ADC section on +1V8_ISO', P18);
row('ADC section on +3V3 (MCU side)', P33);
row('= ADC section, parts only', P5 - P_afe + P18 + P33);
row('LT3045 heat', L5);
row('LT3042 heat', L18);
row('Isolated converter heat', Liso);
row('TOTAL from USB (sensing, no fan)', Pusb + P33);
fprintf('USB current (no fan): %.0f / %.0f mA at 5 V\n', 1e3*(Pusb+P33)/5);
fprintf('Front end share of total: %.0f %% / %.0f %%\n', 100*P_afe./(Pusb+P33));

%% ---------------- equations with numbers ----------------
rule('EQUATIONS WITH NUMBERS (typical)');
fprintf('  +5V_ISO load    = 5 V x %.2f mA            = %.1f mW\n', 1e3*I5(1), 1e3*P5(1));
fprintf('  +1V8_ISO load   = 1.8 V x %.2f mA           = %.1f mW\n', 1e3*I18(1), 1e3*P18(1));
fprintf('  LT3045 loss     = %.1f V x %.2f mA - %.1f mW = %.1f mW\n', Vraw, 1e3*Iin5(1), 1e3*P5(1), 1e3*L5(1));
fprintf('  LT3042 loss     = %.1f V x %.2f mA - %.1f mW = %.1f mW   (drops %.1f V: the largest single loss)\n', Vraw, 1e3*Iin18(1), 1e3*P18(1), 1e3*L18(1), Vraw-1.8);
fprintf('  Converter input = %.1f V x %.2f mA / %.2f    = %.1f mW\n', Vraw, 1e3*(Iin5(1)+Iin18(1)), eta(1), 1e3*Pusb(1));
fprintf('  MCU-side ISO    = 3.3 V x %.2f mA           = %.1f mW\n', 1e3*I33(1), 1e3*P33(1));
fprintf('  TOTAL from USB  = %.1f + %.1f              = %.1f mW typ, %.1f mW max  (budget 2000 mW: %.0f %% / %.0f %%)\n', ...
        1e3*Pusb(1), 1e3*P33(1), 1e3*(Pusb(1)+P33(1)), 1e3*(Pusb(2)+P33(2)), 100*(Pusb+P33)/2);
fprintf('  Not from USB: shunt 90^2 x 1 mOhm = %.1f W from the battery; fan (if fitted) adds its own rating.\n', 90^2*1e-3);

%% ---------------- plot ----------------
names = {'Front end','ADC sect. 5V','ADC sect. 1.8V','Isolators 3.3V','LT3045 loss','LT3042 loss','Converter loss'};
v = 1e3*[P_afe*[1 1]; P5-P_afe; P18; P33; L5; L18; Liso];
h = figure('Color','w','Position',[80 80 800 420]);
barh(v); set(gca,'YTick',1:numel(names),'YTickLabel',names,'YDir','reverse'); grid on;
xlabel('mW'); legend('typ','max','Location','southeast');
title(sprintf('Sensing power from USB: %.0f mW typ, %.0f mW max', 1e3*(Pusb+P33)));
save_fig(h, 'power_budget');
