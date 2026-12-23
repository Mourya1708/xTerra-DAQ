function S = th3_scenarios(S, name)
% th3_scenarios  The 5 main test cases. th3_scenarios('list') prints them.

L = case_list();
if nargin == 1 && ischar(S) && strcmpi(S, 'list')
    fprintf('\n%-18s %s\n', 'case', 'what it tests');
    for i = 1:size(L, 1), fprintf('%-18s %s\n', L{i, 1}, L{i, 2}); end
    S = L(:, 1); return;
end
if ~any(strcmpi(L(:, 1), name))
    error('Unknown case "%s". Run th3_scenarios(''list'').', name);
end
S.run.tag = name;
switch lower(name)
    case 'nominal'
        S.probe.T_set = [0 100 200];

    case 'all_errors_normal'
        S.probe.T_set = [-20 200 85];        % cold (HI range, ~3.0 V) / hot (LO, ~0.12 V) / mid
        S = errors_normal(S);

    case 'max_error'
        S.probe.T_set = [-20 200 85];
        S = errors_max(S);

    case 'best_case'
        S.probe.T_set = [0 100 200];
        S = errors_none(S);

    case 'spike_good'
        S.spike.on = true;
        S.spike.T_before = [25 100 60];      % ranges before: HI, LO, LO
        S.probe.T_set    = [85 150 40];      % after: CH1 read in HI (still fine), CH2/CH3 stay LO
        S.spike.tau = 0; S.spike.t_after = 10e-3; S.spike.frame = 1;
        S = errors_normal(S);

    case 'spike_worst'
        S.spike.on = true;
        S.spike.T_before = [-20 200 25];     % ranges before: HI, LO, HI
        S.probe.T_set    = [200 -20 200];    % 75 R read on 10 k, 106 k read on 2 k, 75 R on 10 k
        S.spike.tau = 0; S.spike.t_after = 10e-3; S.spike.frame = 1;
        S = errors_max(S);
end
end

% ------------------------------------------------------------------------------------------
function S = errors_normal(S)
% Every error source at the level expected on a real board (production spread, not worst case).
N = 3;
S.probe.R25_TOL = [0.8 -0.6 0.3] / 100;  S.probe.B_TOL = [-0.5 0.9 -1.0] / 100;   % +-1 % probes
S.fw.model(:) = {'sh3'};  S.fw.cal_err = 0.05;     % 3-point S-H calibration, 0.05 degC reference
S.div.R1_TOL  = 0.001;                             % 0.1 % R1L / R1H
S.div.REF_ERR = [0.0005 -0.0008 0.0006];           % references inside their 0.1 % tolerance
S.div.R2 = 4700 * 1.005;  S.div.C1 = 470e-12 * 1.02;
S.mux.ILK_EXC = 10e-9;  S.mux.ILK_MEAS = 0.05e-9;  S.cable.ILK_ESD = 10e-9;    % warm board, ~40 degC
S.opa.VOS = 0.3e-3;  S.opa.OPA_GBW = 9e6;  S.opa.OPA_SR = 5.85e6;
S.adc.offset_lsb = 3.0; S.adc.gain_lsb = -3.5; S.adc.inl_lsb = 2.0; S.adc.dnl_sigma = 0.15;
S.adc.noise_lsb = 0.32;  S.adc.lin_table = true;   % datasheet typical ADC (DS14360 Table 103)
S.adcpin.KICK = 1;                                 % ADC sampling capacitor simulated (slower run)
S.supply.LDO_ERR = -0.003;  S.supply.RIP_A = 0.01;  S.supply.RIP_F = 20e3;
S.supply.LDO_NOISE = 30e-6;  S.supply.IDDA_SW = 0.5e-3;
S.emi.EMI_DIFF = 0.3e-3;  S.emi.EMI_F = 20e3;      % motor PWM pickup in each probe loop
S.cable.LEN = [1 1.5 2];  S.fw.RCAB_STORED = 2 * S.cable.RCAB_M * S.cable.LEN;
S.probe.DELTA = 0.85e-3 * ones(1, N);              % firmware assumes 0.9 mW/degC
end

function S = errors_max(S)
% Every error source at its datasheet maximum (or a hard limit), all at the same time.
N = 3;
S.probe.R25_TOL = [1 -1 1] / 100;  S.probe.B_TOL = [-1 1 -1] / 100;
S.fw.model(:) = {'sh3'};  S.fw.cal_err = 0.1;
S.div.R1_TOL  = 0.001;
S.div.REF_ERR = [0.001 -0.001 0.001];              % references at their 0.1 % limit
S.div.R2 = 4700 * 1.01;  S.div.C1 = 470e-12 * 1.05;
S.mux.RON_EXC = 10;  S.mux.RON_MEAS = 8;           % 2 x typical on-resistance
S.mux.CD_EXC = 1.3 * 76e-12;  S.mux.CD_MEAS = 1.3 * 65e-12;
S.mux.QINJ_EXC = 18e-12;  S.mux.QINJ_MEAS = 14e-12;
S.mux.ILK_EXC = 150e-9;  S.mux.ILK_MEAS = 0.5e-9;  S.cable.ILK_ESD = 100e-9;    % 85 degC leakage
S.opa.VOS = 1.6e-3;  S.opa.OPA_GBW = 7e6;  S.opa.OPA_SR = 4.55e6;
S.adc.offset_lsb = 5.5; S.adc.gain_lsb = -11; S.adc.inl_lsb = 6.5; S.adc.dnl_sigma = 0.3;
S.adc.noise_lsb = 0.45;  S.adc.lin_table = true;   % datasheet maximum ADC errors
S.adcpin.KICK = 1;
S.supply.LDO_ERR = -0.01;  S.supply.RIP_A = 0.05;  S.supply.RIP_F = 20e3;
S.supply.LDO_NOISE = 100e-6;  S.supply.IDDA_SW = 2e-3;
S.emi.EMI_DIFF = 2e-3;  S.emi.EMI_F = 20e3;
S.cable.LEN = [2 2 2];  S.fw.RCAB_STORED = 2 * S.cable.RCAB_M * S.cable.LEN;
S.probe.DELTA = 0.7e-3 * ones(1, N);               % probe cools worse than the firmware assumes
end

function S = errors_none(S)
% Ideal parts: only ADC noise (needed for averaging) and quantisation remain.
N = 3;
S.probe.R25_TOL = zeros(1, N);  S.probe.B_TOL = zeros(1, N);
S.fw.model(:) = {'exact'};  S.fw.cal_err = 0;      % probe law known exactly
S.div.R1_TOL = 0;  S.div.REF_ERR = [0 0 0];
S.mux.ILK_EXC = 0;  S.mux.ILK_MEAS = 0;  S.cable.ILK_ESD = 0;
S.opa.VOS = 0;  S.opa.VOS_XOVER = 0;
S.adc.offset_lsb = 0; S.adc.gain_lsb = 0; S.adc.inl_lsb = 0; S.adc.dnl_sigma = 0;
S.adc.noise_lsb = 0.5;
S.supply.LDO_ERR = 0;  S.supply.RIP_A = 0;  S.supply.LDO_NOISE = 0;  S.supply.IDDA_SW = 0;
S.emi.EMI_DIFF = 0;
end

function L = case_list()
L = {
 'nominal',           '1  typical datasheet values, probes at 0 / 100 / 200 degC'
 'all_errors_normal', '2  every error at its expected real-board level, -20 / 200 / 85 degC (big steps between slots)'
 'max_error',         '3  every error at its datasheet maximum at once, -20 / 200 / 85 degC'
 'best_case',         '4  ideal parts (only ADC noise), 0 / 100 / 200 degC'
 'spike_good',        '5a temperature step inside the current range (25->85, 100->150, 60->40 degC), normal errors'
 'spike_worst',       '5b largest steps (-20->200, 200->-20, 25->200 degC) read in the old range, maximum errors'
};
end
