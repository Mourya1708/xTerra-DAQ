%% run_th3.m  -  sim 1: one design case of the Rev 9 front end (LTspice + ADC model + firmware)

clear; clc;

CASE = 'nominal';                 % nominal | all_errors_normal | max_error | best_case | spike_good | spike_worst

S = th3_config();
S = th3_scenarios(S, CASE);

%% ---- your own changes (examples in README.md; every field is in th3_config.m) ----
S.run.ltspice_exe = 'C:\Program Files\ADI\LTspice\LTspice.exe';   % where LTspice.exe is

R = th3_simulate(S);
