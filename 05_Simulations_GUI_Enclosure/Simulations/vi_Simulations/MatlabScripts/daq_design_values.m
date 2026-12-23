function d = daq_design_values()
%DAQ_DESIGN_VALUES  Every number the calculation scripts use, in one place.
%   d = daq_design_values() returns a struct. Each value is tagged with where
%   it comes from:
%     [SCH]  final schematic / LTspice circuit (per leg; both legs identical)
%     [DS]   manufacturer data sheet (typical unless stated)
%     [LTS]  team LTspice result, TYPED IN from your own runs as recorded in the design
%            report (noise and iteration tables). Not read from a file. To recompute
%            them from your simulation, put the .noise exports in data/ (see data/README.txt)
%     [DEF]  design definition (target, convention)
%   Change a value here and every script follows.

%% ---------------- ADC and system ---------------------------------------
d.fs        = 2e6;        % [DEF] sample rate per channel, S/s
d.fband     = 200e3;      % [DEF] signal band for ENOB, Hz
d.Nbits     = 20;         % [DS]  AD4630-20 resolution
d.Vref      = 4.096;      % [DS]  ADR4540 reference, V (ADC span +/-Vref differential)
d.Vocm      = 2.048;      % [DS]  ADC input common mode = Vref/2, V
d.Vrail     = 5.0;        % [SCH] FDA supply, V (single positive rail)
d.Vswing_margin = 0.1;    % [DS]  ADA4945-1 output reaches within 0.1 V of each rail
d.SNR_adc   = 104;        % [DS]  AD4630-20 SNR, dB (full Nyquist, includes quantisation)
d.THD       = -103.5;     % [DEF] conservative THD for the chain, dBc (ADC alone is far better)
d.tj_parts  = [1.42 1.02 0.32]*1e-12;  % [DS] jitter: XO, 74LVC161 counter, routing, s rms
d.INL_ppm   = 0.8;        % [DS]  AD4630-20 INL, ppm of span (used in accuracy)
d.ref_tc    = 2e-6;       % [DS]  ADR4540B drift, 1/degC

%% ---------------- Current channel  [SCH] --------------------------------
d.I.Rsh = 1e-3;           % shunt, ohm (Isabellenhuette PBV-R001)
d.I.Lsh = 5e-9;           % shunt inductance used in the model, H
d.I.R1  = 10;             % series / surge resistor
d.I.C1d = 380e-9;         % L-compensation cap, differential (leg-to-leg)
d.I.R3  = 20;             % pole-1 resistor
d.I.C2d = 11e-9;          % MFB input cap, differential
d.I.R5  = 20;             % MFB resistor into the FDA input
d.I.R7  = 536;            % MFB feedback resistor (sets the gain)
d.I.C3  = 270e-12;        % MFB feedback cap (output to FDA input)
d.I.R10 = 49.9;           % pole-3 resistor
d.I.C5d = 5.6e-9;         % pole-3 cap, differential
d.I.R36 = 10;             % ADC input resistor
d.I.C6  = 1.5e-9;         % ADC input cap, each leg to ground

%% ---------------- Voltage channel  [SCH] --------------------------------
d.V.Rdiv  = 4.99e3;       % divider resistor (4 in series per leg)
d.V.Cdiv  = 1e-9;         % cap across each divider resistor
d.V.Ndiv  = 4;            % resistors per leg
d.V.R17   = 1.0e3;        % top tap to ground
d.V.C17   = 10e-9;        % top tap to ground
d.V.R54   = 2.55e3;       % bottom tap to ground   (offset pair)
d.V.R25   = 1.54e3;       % bottom tap to VREF_OFS (offset pair, changed value)
d.V.C24   = 10e-9;        % bottom tap to ground
d.V.Rofs  = 100;          % VREF -> VREF_OFS filter resistor
d.V.Cofs  = 22e-6;        % VREF_OFS filter cap
d.V.R18   = 1.0e3;        % MFB input resistor
d.V.C18d  = 430e-12;      % MFB cap, differential (between the two A nodes)
d.V.R19   = 499;          % MFB resistor into the FDA input
d.V.R20   = 2.87e3;       % MFB feedback resistor
d.V.C19   = 120e-12;      % MFB feedback cap
d.V.R29   = 49.9;         % pole-3 resistor
d.V.C29d  = 2.4e-9;       % pole-3 cap, differential
d.V.R31   = 10;           % ADC input resistor
d.V.C30   = 1.5e-9;       % ADC input cap, each leg to ground

%% ---------------- Amplifier ADA4945-1  [DS] -----------------------------
d.fda.en = 2.0e-9;        % input voltage noise, V/rtHz at 100 kHz (data sheet); taken flat
d.fda.in = 1.0e-12;       % [ASM] input current noise, A/rtHz - NOT CHECKED: put the ADA4945-1 data-sheet value at 100 kHz here
                          %       (it is 0.1 % of the current-channel noise but 6 % of the voltage-channel hand model)
d.fda.A0 = 1e7;           % open-loop gain used in the nodal solve (ideal-like)

%% ---------------- Team LTspice results  [LTS] ---------------------------
% Front-end noise at the ADC input from your LTspice .noise runs (full ADA4945-1 macro-model).
% fe_band and fe_50M: LTspice integrals. fold: LTspice density folded at 2 MSPS in the earlier MATLAB model.
d.lts.I.fe_band  = 24.63e-6;  % 0-200 kHz, V rms
d.lts.V.fe_band  = 11.81e-6;
d.lts.I.fold     = 3.23e-6;   % noise above 1 MHz folded into 0-200 kHz (LTspice density, folded in MATLAB)
d.lts.V.fold     = 2.11e-6;
d.lts.I.fe_50M   = 42.07e-6;  % 0-50 MHz (all of it folds into 0-1 MHz at 2 MSPS)
d.lts.V.fe_50M   = 19.28e-6;
d.lts.I.f3dB     = 270e3;     % -3 dB from LTspice .ac
d.lts.V.f3dB     = 310e3;

%% ---------------- Design iterations  [LTS] ------------------------------
% Your iteration runs (LTspice .noise + MATLAB folding), as in the report's iteration table.
% V_tot for the 4th-order runs (17.0 uV) is from the same 4th-order simulation set.
% columns: filter order, shunt (ohm), I front end, I folded, V total noise (V rms, 0-200 kHz)
d.iter.name  = {'3rd, 5 mOhm','4th, 5 mOhm','3rd, 1 mOhm (final)','4th, 1 mOhm'};
d.iter.order = [3 4 3 4];
d.iter.Rsh   = [5e-3 5e-3 1e-3 1e-3];
d.iter.I_fe  = [6.85 9.55 24.63 31.53]*1e-6;
d.iter.I_fold= [1.25 0.99 3.23 2.62]*1e-6;
d.iter.V_tot = [14.54 17.0 14.54 17.0]*1e-6;   % voltage channel does not see the shunt
d.iter.final = 3;
end
