function Rx = rw_cable_extra(S, T_probe)
Rcab = 2 * S.cable.RCAB_M * S.cable.LEN;
Rx = Rcab .* S.cable.HOT_FRAC .* S.cable.TC_CU .* (T_probe(:)' - 25) + S.cable.R_CONTACT;
end
