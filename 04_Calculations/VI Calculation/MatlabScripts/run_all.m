%% run_all.m  -  run every calculation; text goes to the command window, plots to results/
% Each script can also be run on its own.
here = fileparts(mfilename('fullpath')); cd(here);
scripts = {'s1_transfer_bandwidth','s2_noise_enob_stages','s3_enob_vs_frequency', ...
           's4_iterations','s5_power_budget','s6_shunt_thermal'};
for k = 1:numel(scripts)
    fprintf('\n\n================================  %s  ================================\n', scripts{k});
    run(fullfile(here, [scripts{k} '.m']));
end
fprintf('\nPlots saved in the results folder\n');
