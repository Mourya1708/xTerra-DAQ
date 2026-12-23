%% th3_run_all.m  -  run the 5 main cases (6 runs) and write summary_th3.csv
clear; clc;
LTSPICE_EXE = 'C:\Program Files\ADI\LTspice\LTspice.exe';
CASES = th3_scenarios('list');
rows = {};
for i = 1:numel(CASES)
    S = th3_config();
    S = th3_scenarios(S, CASES{i});
    S.run.ltspice_exe = LTSPICE_EXE;
    try
        R = th3_simulate(S);
        ok = ~(R.F.open | R.F.short);
        rows(end + 1, :) = {CASES{i}, R.worst_err, max(abs(R.err_elec(ok))), max(R.res_pp(ok)), ...
            mean(R.ENOB1(1:3)), mean(R.ENOB_avg(1:3)), mean(R.ENOB_acc_raw(1:3)), mean(R.ENOB_acc_cal(1:3)), ...
            R.bank_fault, R.pass}; %#ok<AGROW>
    catch err
        rows(end + 1, :) = {CASES{i}, NaN, NaN, NaN, NaN, NaN, NaN, NaN, 0, false}; %#ok<AGROW>
        fprintf('%s: ERROR %s\n', CASES{i}, err.message);
    end
end
pf = {'FAIL', 'pass'};
fprintf('\n%-18s %9s %9s %9s %7s %7s %7s %7s %5s %s\n', 'case', 'max|err|', 'elec', 'res p-p', ...
    'ENOB1', 'ENOBavg', 'ENOBraw', 'ENOBcal', 'bank', 'result');
fid = fopen('summary_th3.csv', 'w');
fprintf(fid, 'case,max_abs_err_C,max_abs_err_elec_C,res_pp_C,ENOB_one,ENOB_avg,ENOB_acc_raw,ENOB_acc_cal,bank_fault,pass\n');
for i = 1:size(rows, 1)
    fprintf('%-18s %9.3f %9.3f %9.4f %7.2f %7.2f %7.2f %7.2f %5d %s\n', rows{i, 1:9}, pf{rows{i, 10} + 1});
    fprintf(fid, '%s,%.4f,%.4f,%.5f,%.3f,%.3f,%.3f,%.3f,%d,%d\n', rows{i, :});
end
fclose(fid);
C = th3_config();
fprintf('Saved summary_th3.csv (pass = worst |error| <= %.2f degC and resolution p-p <= %.2f degC)\n', C.run.pass_limit, C.run.res_limit);
