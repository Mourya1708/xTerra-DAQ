function S = th3_config()
% th3_config  Every parameter of the sim 1 suite with its default. Per-channel vectors are CH1..CH3, SI units.

N = 3;

%% ---------------- how to run ----------------
S.run.ltspice_exe = 'C:\Program Files\ADI\LTspice\LTspice.exe';   % check this path on your PC
S.run.run_ltspice = true;        % false = reuse the last th3_rev9.raw / .log
S.run.use_raw     = true;        % true = sample the LTspice waveform; false = slot average from the .log
S.run.ascii_raw   = false;       % true = ask LTspice for an ASCII .raw (slower, easier to inspect)
S.run.make_plots  = true;
S.run.tag         = 'run';       % prefix for result files
S.run.pass_limit  = 0.4;         % pass / fail limit on |error|, degC
S.run.res_limit   = 0.2;         % pass / fail limit on the resolution (peak-to-peak), degC

%% ---------------- slot timing (Rev 9 firmware) ----------------
S.timing.TSTART   = 1e-3;        % first slot starts here (supplies settle before it)
S.timing.TSLOT    = 625e-6;      % one slot (Rev 9): 6 slots used here (CH1-CH3, A14-A16)
S.timing.TFRAME   = 10e-3;       % frame period = 100 Hz reading rate (sets the self-heating duty)
S.timing.TSETTLE  = 100e-6;      % ADC trigger after the slot start (settling window)
S.timing.TEXC_OFF = 600e-6;      % EXC_EN falls (excitation and measurement mux off)
S.timing.TEN_DLY  = 50e-9;       % EXC_EN rises this long after the address lines
S.timing.TMAXSTEP = 100e-9;      % LTspice maximum time step

%% ---------------- supplies ----------------
S.supply.V5_NOM   = 5.0;         % +5V from the buck
S.supply.RIP_A    = 0;           % ripple on +5V, V peak (motor PWM / buck)
S.supply.RIP_F    = 20e3;        % ripple frequency, Hz
S.supply.V5_NOISE = 0;           % broadband noise on +5V, V rms (approximate, LTspice white())
S.supply.RFB_DC   = 0.15;        % FB101 DC resistance
S.supply.LFB      = 1e-6;        % FB101 low-frequency inductance
S.supply.RFB_HF   = 600;         % FB101 loss resistance (600 ohm at 100 MHz)
S.supply.R_179    = 1;           % damping resistor FB101 -> 5V_A
S.supply.C_101    = 10e-6;   S.supply.ESR_C101 = 5e-3;
S.supply.VLDO     = 3.3;         % U101 TLV75533P nominal output = VDDA = VREF+ = excitation
S.supply.LDO_ERR  = 0;           % output error, fraction (+-0.01 = +-1 %)
S.supply.LDO_ROUT = 60e-3;       % DC output resistance
S.supply.LDO_L    = 1.6e-6;      % output inductance (sets the load-step response, ~10 us)
S.supply.LDO_RD   = 0.5;         % damping across LDO_L
S.supply.LDO_PSRR_DB = 50;       % rejection of 5V_A ripple
S.supply.LDO_NOISE = 0;          % LDO output noise, V rms (approximate)
S.supply.LDO_NBW   = 1e6;        % LDO noise bandwidth, Hz
S.supply.C_104    = 4.7e-6;  S.supply.ESR_C104 = 5e-3;
S.supply.C_151    = 1e-6;        % at the MCU VREF+ pin
S.supply.C_152    = 100e-9;      % at the MCU VREF+ pin
S.supply.IDDA     = 1e-3;        % MCU VDDA + VREF+ steady current
S.supply.IDDA_SW  = 0;           % extra square-wave current at the ADC conversion rate, A

%% ---------------- dividers and references ----------------
S.div.R1L     = 2000;            % low-range top resistor (R103 ...)
S.div.R1H     = 10000;           % high-range top resistor (R183 ...)
S.div.R1_TOL  = 0;               % random tolerance of every R1, fraction (0.001 = 0.1 %)
S.div.R1_SEED = 7;               % seed for those tolerances
S.div.R2      = 4700;            % series filter resistor (R104 ...)
S.div.C1      = 470e-12;         % filter capacitor C0G (C112 ...)
S.div.RREF    = [63.4 93.1e3 698];   % A14, A15, A16 reference resistors (nominal)
S.div.REF_ERR = [0 0 0];         % actual error of each reference resistor, fraction

%% ---------------- multiplexers ----------------
S.mux.RON_EXC = 5;     S.mux.CS_EXC = 13e-12;  S.mux.CD_EXC = 76e-12;  S.mux.QINJ_EXC = 9e-12;
S.mux.ILK_EXC = 0;     % TMUX1208 off-leakage out of each source pin, A (datasheet max 75 nA @25 C, 150 nA @85 C)
S.mux.RON_MEAS = 4;    S.mux.CS_MEAS = 7e-12;  S.mux.CD_MEAS = 65e-12; S.mux.QINJ_MEAS = 7e-12;
S.mux.ILK_MEAS = 0;    % TMUX1108 leakage, A (<= 0.5 nA @85 C)

%% ---------------- cable, ESD ----------------
S.cable.LEN    = ones(1, N);     % cable length per channel, m
S.cable.RCAB_M = 0.0842;         % per conductor, ohm/m (24 AWG)
S.cable.CCAB_M = 50e-12;         % pair capacitance, F/m
S.cable.CESD   = 0.5e-12;        % TPD4E05U06 channel capacitance
S.cable.ILK_ESD = 10e-9;         % TPD4E05U06 leakage, A

%% ---------------- the 3 probes (the TRUE physical probes) ----------------
S.probe.T_set   = [0 100 200];             % temperature of the medium, degC
S.probe.R25     = 10e3 * ones(1, N);       % nominal R25 (what the datasheet says)
S.probe.B       = 3950 * ones(1, N);       % nominal B25/50
S.probe.R25_TOL = zeros(1, N);             % actual deviation of this probe's R25, fraction
S.probe.B_TOL   = zeros(1, N);             % actual deviation of this probe's B, fraction
S.probe.C3      = 5.7e-8;                  % curvature of the real R-T law (0 = pure Beta probe)
S.probe.DELTA   = 0.9e-3 * ones(1, N);     % true dissipation constant, W/degC (still air)
S.probe.SELF_HEAT = true;                  % heat each probe by its own excitation power
S.probe.RANGE   = repmat({'AUTO'}, 1, N);  % 'AUTO', 'LO' or 'HI' per channel
S.probe.R_TO_HI = 5.4e3;                   % auto-range: go to R1H above this R
S.probe.R_TO_LO = 3.6e3;                   % auto-range: go to R1L below this R
S.probe.PREV_RANGE = zeros(1, N);          % range used in the previous frame (0 = LO, 1 = HI)

%% ---------------- temperature spike (used by the spike cases) ----------------
S.spike.on       = false;
S.spike.T_before = [25 25 25];   % medium temperature in the frames before the spike, degC
S.spike.tau      = 0;            % probe thermal time constant, s (0 = probe follows instantly)
S.spike.t_after  = 10e-3;        % time from the spike to this reading, s (10 ms = next frame)
S.spike.frame    = 1;            % 1 = first reading after the spike (old range); 2 = after re-ranging

%% ---------------- per-channel faults ----------------
S.fault.OPEN  = zeros(1, N);     % 1 = probe open circuit
S.fault.SHORT = zeros(1, N);     % 1 = leads shorted at the probe (S.fault.RSHORT)
S.fault.RBAD  = zeros(1, N);     % extra series resistance, ohm (bad crimp, corroded pin)
S.fault.RLEAK = 1e15 * ones(1, N); % resistance across the probe, ohm (moisture, damaged sleeve)
S.fault.FV    = zeros(1, N);     % 1 = lead touches the VFAULT rail
S.fault.VFAULT = 12;             % that rail, V
S.fault.RFV    = 1;              % contact resistance of that short, ohm
S.fault.RSHORT = 0.1;            % lead-to-lead short resistance, ohm

%% ---------------- interference ----------------
S.emi.EMI_DIFF = 0;              % differential voltage induced in every probe loop, V peak
S.emi.EMI_F    = 20e3;           % its frequency, Hz (motor PWM)

%% ---------------- U112 TLV9062 buffer (behavioural model) ----------------
S.opa.OPA_5V    = 1;             % 1 = V+ on 5V_A (Rev 9); 0 = V+ on 3V3_A (Rev 8)
S.opa.VOS       = 0.3e-3;        % input offset, V (datasheet typ 0.3 mV, max 1.6 mV)
S.opa.VOS_XOVER = 0.5e-3;        % extra offset once the input enters the crossover region, V
S.opa.OPA_XOVER = 1.4;           % crossover starts at V+ - this, V
S.opa.OPA_GBW   = 10e6;
S.opa.OPA_AOL   = 1e5;           % DC open-loop gain (100 dB)
S.opa.OPA_GM    = 1e-3;          % internal (sets the compensation capacitor)
S.opa.OPA_SR    = 6.5e6;         % slew rate, V/s
S.opa.OPA_P2    = 15e6;          % second pole, Hz
S.opa.OPA_VSW   = 0.02;          % output swing limit from each rail, V
S.opa.OPA_ROUT  = 100;           % open-loop output resistance, ohm
S.opa.OPA_IQ    = 0.54e-3;       % supply current, A

%% ---------------- ADC pin network ----------------
S.adcpin.RISO     = 33;          % R166
S.adcpin.CADC_PIN = 1e-9;        % C146 C0G
S.adcpin.KICK     = 0;           % 1 = simulate the ADC sampling switch in LTspice (slow)
S.adcpin.CSAMP_ADC = 3e-12;      % STM32 sampling capacitor
S.adcpin.RSW_ADC  = 1500;        % sampling switch resistance (assumed)
S.adcpin.CDITH    = 1e-15;       % C157 (DNP = 1 fF; fitted = 47 pF)
S.adcpin.DITH_A   = 0;           % dither triangle at C156, V peak (about 0.08 V when fitted)
S.adcpin.DITH_F   = 10e3;        % 10 kHz = 5 periods per 500 us window

%% ---------------- STM32H7R3 ADC (12-bit SAR) ----------------
S.adc.bits        = 12;
S.adc.fadc        = 64e6;        % ADC kernel clock, Hz
S.adc.smp_cycles  = 12.5;        % sampling time, cycles
S.adc.conv_cycles = 12.5;        % conversion time, cycles (bits + 0.5)
S.adc.nsamp       = 1280;        % conversions per reading
S.adc.ovs_ratio   = 16;          % hardware oversampler: sum of this many conversions
S.adc.ovs_shift   = 0;           % right shift of each oversampled result
S.adc.offset_lsb  = 3.0;         % offset error (DS14360 Table 103: 3 typ / 5.5 max)
S.adc.gain_lsb    = -3.5;        % gain error at full scale (3.5 typ / 11 max)
S.adc.inl_lsb     = 2.0;         % INL peak (2 typ / 6.5 max, single-ended)
S.adc.inl_shape   = 'mixed';     % 'bow' | 's' | 'sawtooth' | 'mixed' | 'random' | 'none'
S.adc.dnl_sigma   = 0.15;        % random spread of code edges, LSB rms
S.adc.wide_codes  = [];          % [code extra_width_LSB; ...] e.g. [2048 2] = one 3-LSB-wide code
S.adc.noise_lsb   = 0.32;        % input-referred noise per conversion, LSB rms
S.adc.vref_mode   = 'sim';       % 'sim' = use simulated V(3V3_A) per sample; 'nominal' = fixed VLDO
S.adc.seed        = 1;           % same seed = same "chip"
S.adc.mc_runs     = 20;          % repeated reads per channel to measure noise / resolution
S.adc.lin_table   = true;        % firmware has the per-board linearity table (Rev 9)
S.adc.lin_resid   = 0.25;        % fraction of the INL the table leaves behind
S.adc.lin_noise_lsb = 0.03;      % measurement noise of the table, LSB rms

%% ---------------- firmware ----------------
S.fw.fit        = 'linear';      % code -> ratio through the anchors: 'linear' | 'quadratic' | 'none'
S.fw.ref_frames = 8;             % each reference averaged over 8 frames (80 ms)
S.fw.model      = repmat({'sh3'}, 1, N);  % per channel: 'sh3' | 'beta' | 'exact' (exact isolates the electronics)
S.fw.cal_points = [25 110 190];  % calibration temperatures for 'sh3', degC
S.fw.cal_err    = 0.05;          % reference thermometer error during calibration, degC rms
S.fw.R1L_EFF    = 2005;            % stored R1L + mux R_on
S.fw.R1H_EFF    = 10005;         % stored R1H + mux R_on
S.fw.RCAB_STORED = 2 * 0.0842 * ones(1, N);   % stored cable loop resistance per channel
S.fw.DELTA      = 0.9e-3 * ones(1, N);         % dissipation constant used for the correction
S.fw.selfheat_correct = true;
S.fw.ref_resid_max  = 2;         % bank fault if an anchor misses the fit by more than this, LSB
S.fw.ref_drift_max  = 0.005;     % bank fault if a reference moves more than this from nominal
S.fw.open_T  = -30;              % open probe = reading colder than this (HI range), degC
S.fw.short_T = 215;              % short = reading hotter than this (LO range), degC
end
