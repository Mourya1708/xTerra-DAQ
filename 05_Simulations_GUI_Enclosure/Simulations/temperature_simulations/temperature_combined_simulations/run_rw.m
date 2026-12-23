clear; clc; close all;

P.LTSPICE_EXE = 'C:\Program Files\ADI\LTspice\LTspice.exe';
P.TESTS       = [1 2 4 5 6];      % test cases to run: 1 probes, 2 ramps, 4 range thresholds, 5 faults, 6 motor PWM

P.PROBE_TAU   = 10;               % probe thermal time constant, s
P.PROBE_R25   = 10e3;             % reference probe (Eaton NDBG104F3950B1F as used in the report)
P.PROBE_B     = 3950;
P.PASS_LIMIT  = 0.4;              % accuracy limit, degC
P.RES_LIMIT   = 0.2;              % resolution limit (peak-to-peak), degC
P.FW_AVG_FRAMES = 1;             % frames averaged per reported value (1 = design: every 10 ms frame; 2 cancels 50 Hz hum)

% real-world operating conditions (battery robot, motors running, laptop on USB)
P.FIELD.ADC_NOISE_LSB = 0.55;     % STM32 ADC noise per conversion, LSB rms
P.FIELD.RIPPLE_5V     = 10e-3;    % +5 V buck ripple at 20 kHz, V peak
P.FIELD.PWM_PICKUP    = 0.5e-3;   % motor PWM pickup in each twisted-pair probe loop, V peak
P.FIELD.PWM_FREQ      = 19e3;     % motor PWM frequency, Hz (not a multiple of 2 kHz)
P.FIELD.PWM_XTAL_PPM  = 50;       % PWM clock offset against the ADC clock, ppm
P.FIELD.HUM_50HZ      = 0.2e-3;   % residual 50 Hz hum in the probe loop (laptop charger ground loop), V peak
P.FIELD.HUM_100HZ     = 0.1e-3;   % residual 100 Hz hum, V peak
P.FIELD.MAINS_F       = 50.02;    % mains frequency, Hz
P.FIELD.MUX_LEAK      = 10e-9;    % TMUX1208 off-leakage at board temperature, A
P.FIELD.BOARD_T       = 45;       % board temperature in operation, degC (calibrated at 25 degC)
P.FIELD.CABLE_M       = 2;        % probe cable length, m (24 AWG twisted pair)

% TC1 probe sweep (steady state) + staircase
P.TC1.R25    = [4.7e3 10e3 22e3 47e3 100e3];
P.TC1.BETA   = [3000 3950 4500];
P.TC1.TEMPS  = -20:10:200;
P.TC1.FRAMES = 100;               % frames held per temperature (1 s)
P.TC1.CLAIM  = [8.4e3 155e3];     % R25 range claimed in the report (pass/fail only inside it)
P.TC1.STAIR_R25    = [10e3 22e3 100e3];
P.TC1.STAIR_B      = [3950 3950 3950];
P.TC1.STAIR_LEVELS = -20:20:200;
P.TC1.STAIR_DWELL  = 50;          % s per level (5 tau)

% TC2 ramps and steps: CH1 T_LO -> T_HI, CH2 T_HI -> T_LO, CH3 static
P.TC2.RATES  = [0.5 5 Inf];       % degC/s of the medium (Inf = step)
P.TC2.NAMES  = {'slow', 'fast', 'step'};
P.TC2.LABELS = {'slow ramp 0.5 degC/s', 'fast ramp 5 degC/s', 'step (probe moved between baths)'};
P.TC2.T_LO = -20;  P.TC2.T_HI = 200;  P.TC2.STATIC_T = 85;
P.TC2.HOLD_PRE = 5;  P.TC2.HOLD_POST = 5;  P.TC2.SETTLE_TAU = 10;

% TC4 range thresholds
P.TC4.DURATION = 500;             % s
P.TC4.WOBBLE   = [0.3 37 0.1 11]; % CH1/CH2 medium wobble around the threshold: amp1 degC, period1 s, amp2, period2
P.TC4.TRI      = [35 60 0.2];     % CH3 triangle: low degC, high degC, rate degC/s
P.TC4.MIN_GAP  = 1;               % s, minimum time between two range changes (chatter)
P.TC4.SW_TOL_PCT = 1;             % switch must happen within this % of the threshold resistance

% TC5 faults on CH2 (CH1 and CH3 healthy neighbours)
P.TC5.BASE = 5;  P.TC5.REC = 8;  P.TC5.REC_MAX = 3;  P.TC5.ADJ_LIMIT = 0.1;
P.TC5.OPEN_R = 10e6;  P.TC5.SHORT_R = 1;  P.TC5.VBAT = 12;
P.TC5.BURST_AT = 300e-6;  P.TC5.BURST_LEN = 20e-6;  P.TC5.BURST_V = 5;
P.TC5.FAULTS = { ...
    struct('name', 'open',         'label', 'cable cut (10 MOhm), probe at 25 degC',            'T', [60 25 150],  'frames', 5, 'expect', 4), ...
    struct('name', 'short',        'label', 'crushed cable (1 Ohm), probe at 25 degC',           'T', [60 25 150],  'frames', 5, 'expect', 5), ...
    struct('name', 'battery',      'label', 'lead touching +12 V, probe at 85 degC',             'T', [60 85 150],  'frames', 5, 'expect', 4), ...
    struct('name', 'intermittent', 'label', 'connector drop-out 1 frame (vibration), 120 degC',  'T', [60 120 150], 'frames', 1, 'expect', 0), ...
    struct('name', 'burst',        'label', '20 us transient burst at the ADC pin, 150 degC',     'T', [60 150 25],  'frames', 1, 'expect', 6)};

% TC6 motor PWM
P.TC6.FREQS  = [2500 3000 5000 7000 9000 11000 13000 15000 17000 19000 21000 23000 25000];
P.TC6.TEMPS  = [-20 100 200];
P.TC6.FRAMES = 60;
P.TC6.PROFILE = [2 0; 6 1; 1 4; 3 1; 2 0];   % motor profile: [duration s, pickup x PWM_PICKUP] off/cruise/stall/cruise/off

P.CHAR_POINTS  = 30;              % LTspice resistance grid per range
P.USE_CACHE    = true;            % reuse identical LTspice runs (cache folder)
P.LTSPICE_KICK = false;           % true = ADC sampling capacitor simulated in LTspice (slower)
P.SELFTEST     = true;
P.SELFTEST_LIMIT = 0.1;

P.folder = fileparts(mfilename('fullpath'));
if isempty(P.folder), P.folder = pwd; end
addpath(P.folder);
P.stamp = datestr(now, 'yyyy-mm-dd HH:MM');
P.PROFILE_TEXT = sprintf('PWM %.1f mV @ %.0f kHz, hum %.1f mV, ripple %.0f mV, %g m cable', ...
    P.FIELD.PWM_PICKUP * 1e3, P.FIELD.PWM_FREQ / 1e3, P.FIELD.HUM_50HZ * 1e3, P.FIELD.RIPPLE_5V * 1e3, P.FIELD.CABLE_M);
P.out = fullfile(P.folder, 'results', ['realworld_' datestr(now, 'yyyymmdd_HHMMSS')]);
if ~exist(P.out, 'dir'), mkdir(P.out); end
fprintf('Real-world test suite - results in %s\n', P.out);
if P.SELFTEST && ~rw_selftest(P)
    error('Self-test failed: the testbench is broken, no test case was run.');
end
fns = containers.Map({1, 2, 4, 5, 6}, {@rw_tc1_probes, @rw_tc2_ramps, @rw_tc4_threshold, @rw_tc5_faults, @rw_tc6_pwm});
summary = {};
t_all = tic;
for tc = P.TESTS
    t0 = tic;
    try
        fn = fns(tc);
        Rr = fn(P);
        summary = [summary; Rr.summary];
        fprintf('[TC%d] done in %.0f s\n', tc, toc(t0));
    catch err
        fprintf(2, '[TC%d] FAILED: %s\n', tc, err.message);
        for s = 1:numel(err.stack), fprintf(2, '     in %s line %d\n', err.stack(s).name, err.stack(s).line); end
        summary(end + 1, :) = rw_row(sprintf('TC%d', tc), 'did not run', err.message, NaN, NaN, 0);
    end
    close all;
end
rw_csv(fullfile(P.out, 'summary_realworld.csv'), {'test', 'item', 'metric', 'value', 'limit', 'pass'}, summary);
rw_summary_plot(P, summary);
fprintf('\n================ SUMMARY (real-world profile) ================\n');
for i = 1:size(summary, 1)
    fprintf('%-4s %-62s %-50s %10.4g  %s\n', summary{i, 1}, summary{i, 2}, summary{i, 3}, summary{i, 4}, rw_pf(summary{i, 6}));
end
fprintf('Total time %.0f min. Graphs and CSV files: %s\n', toc(t_all) / 60, P.out);
