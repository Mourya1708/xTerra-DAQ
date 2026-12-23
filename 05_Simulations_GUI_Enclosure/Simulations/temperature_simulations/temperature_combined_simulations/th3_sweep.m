%% th3_sweep.m  -  error, resolution and ENOB versus temperature, -20 to 200 degC
clear; clc;
LTSPICE_EXE = 'C:\Program Files\ADI\LTspice\LTspice.exe';
CASE = 'nominal';
T_MIN = -20; T_MAX = 200; NRUNS = 8;          % 8 runs -> 24 temperatures
T_list = linspace(T_MIN, T_MAX, 3 * NRUNS);
T_all = []; E = []; Ee = []; Ea = []; Res = []; En1 = []; EnA = []; EnC = [];
for r = 1:NRUNS
    S = th3_config(); S = th3_scenarios(S, CASE);
    S.run.ltspice_exe = LTSPICE_EXE; S.run.make_plots = false;
    S.run.tag = sprintf('sweep_%s_%d', CASE, r);
    S.probe.T_set = T_list(r:NRUNS:end);       % spread each run over the whole range
    R = th3_simulate(S);
    T_all = [T_all R.T_true]; E = [E R.err_total]; Ee = [Ee R.err_elec]; Ea = [Ea R.err_analog]; %#ok<AGROW>
    Res = [Res R.res_pp]; En1 = [En1 R.ENOB1(1:3)]; EnA = [EnA R.ENOB_avg(1:3)]; EnC = [EnC R.ENOB_acc_cal(1:3)]; %#ok<AGROW>
end
[T_all, ix] = sort(T_all); E = E(ix); Ee = Ee(ix); Ea = Ea(ix); Res = Res(ix); En1 = En1(ix); EnA = EnA(ix); EnC = EnC(ix);
figure('Name', 'Temperature sweep');
subplot(3, 1, 1);
plot(T_all, E, 'o-', T_all, Ee, 's--', T_all, Ea, 'd:'); grid on; hold on;
plot([T_MIN T_MAX], [0.2 0.2], 'k:', [T_MIN T_MAX], [-0.2 -0.2], 'k:', [T_MIN T_MAX], [0.4 0.4], 'r:', [T_MIN T_MAX], [-0.4 -0.4], 'r:'); hold off;
ylabel('error (degC)'); legend('Total', 'Electronics + ADC', 'Analogue only', 'Location', 'best');
title(['Sweep - ' strrep(CASE, '_', ' ')]);
subplot(3, 1, 2); semilogy(T_all, Res, 'o-'); grid on; ylabel('resolution p-p (degC)');
subplot(3, 1, 3); plot(T_all, En1, 'o-', T_all, EnA, 's-', T_all, EnC, 'd-'); grid on;
ylabel('ENOB (bits)'); xlabel('temperature (degC)'); legend('one conversion', 'averaged', 'accuracy after cal', 'Location', 'best');
saveas(gcf, sprintf('sweep_%s.png', CASE));
M = [T_all(:) E(:) Ee(:) Ea(:) Res(:) En1(:) EnA(:) EnC(:)];
fid = fopen(sprintf('sweep_%s.csv', CASE), 'w');
fprintf(fid, 'T_C,err_total_C,err_elec_C,err_analog_C,res_pp_C,ENOB_one,ENOB_avg,ENOB_acc_cal\n');
fprintf(fid, '%.3f,%.4f,%.4f,%.4f,%.5f,%.3f,%.3f,%.3f\n', M'); fclose(fid);
fprintf('Saved sweep_%s.csv and sweep_%s.png\n', CASE, CASE);
