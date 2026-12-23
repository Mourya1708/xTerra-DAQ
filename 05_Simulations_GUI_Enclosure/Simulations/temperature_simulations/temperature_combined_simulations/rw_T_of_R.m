function T = rw_T_of_R(S, k, R)
R25 = S.probe.R25(k) * (1 + S.probe.R25_TOL(k));  B = S.probe.B(k) * (1 + S.probe.B_TOL(k));
T = fzero(@(x) log(rw_probe_R(x, R25, B, S.probe.C3(k))) - log(R), [-80 300]);
end
