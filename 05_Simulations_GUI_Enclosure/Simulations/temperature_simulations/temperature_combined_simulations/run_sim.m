%% run_sim.m  -  combined launcher for the two simulations of th3_rev9.asc
%  SELECT = 1 : sim 1, design cases (nominal, all errors, max error, best case, spikes)
%  SELECT = 2 : sim 2, real-world suite (TC1 probe sweep, TC2 ramps, TC4 range thresholds,
%               TC5 faults, TC6 motor PWM)
%  Each simulation keeps its own settings in its own script: run_th3.m (sim 1) and run_rw.m (sim 2).

SELECT = 1;              % 1 or 2
SIM1   = 'run_th3';      % sim 1 only: run_th3 | th3_run_all | th3_sweep | th3_adc_enob

here = fileparts(mfilename('fullpath'));
if isempty(here), here = pwd; end
cd(here);

switch SELECT
    case 1
        switch SIM1
            case {'run_th3', 'th3_run_all', 'th3_sweep'}
                fprintf('run_sim: SELECT = 1 -> sim 1 (%s.m)\n', SIM1);
                run(fullfile(here, [SIM1 '.m']));
            case 'th3_adc_enob'
                fprintf('run_sim: SELECT = 1 -> sim 1 (th3_adc_enob)\n');
                th3_adc_enob();
            otherwise
                error('run_sim: SIM1 must be run_th3, th3_run_all, th3_sweep or th3_adc_enob.');
        end
    case 2
        fprintf('run_sim: SELECT = 2 -> sim 2 (run_rw.m)\n');
        run(fullfile(here, 'run_rw.m'));
    otherwise
        error('run_sim: SELECT must be 1 (design cases) or 2 (real-world suite).');
end
