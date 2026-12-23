function [T_probe, R_probe, rng6, T_true] = th3_operating_point(S)
% th3_operating_point  Probe temperature, resistance and range in each of the 6 slots.
N = 3;
R25 = S.probe.R25 .* (1 + S.probe.R25_TOL);
B   = S.probe.B   .* (1 + S.probe.B_TOL);
T_med = S.probe.T_set(:)';
T_true = T_med;
prev = S.probe.PREV_RANGE;
if S.spike.on
    Tb = S.spike.T_before(:)';
    if S.spike.tau > 0
        T_true = Tb + (T_med - Tb) * (1 - exp(-S.spike.t_after / S.spike.tau));
    end
    prev = auto_range(probe_true_R(Tb, R25, B, S.probe.C3), S, prev);   % range before the spike
    if S.spike.frame >= 2
        prev = auto_range(probe_true_R(T_true, R25, B, S.probe.C3), S, prev);
    end
end
R_set = probe_true_R(T_true, R25, B, S.probe.C3);

rng = zeros(1, N);
for k = 1:N
    switch upper(S.probe.RANGE{k})
        case 'LO', rng(k) = 0;
        case 'HI', rng(k) = 1;
        otherwise
            if S.spike.on, rng(k) = prev(k);                 % firmware uses the range it already had
            else, rng(k) = auto_range(R_set(k), S, prev(k)); end
    end
end
if any(S.fault.OPEN), rng(S.fault.OPEN > 0 & strcmpi(S.probe.RANGE, 'AUTO')) = 1; end
rng6 = [rng 0 0 0];

% self-heating: only while the channel is excited (duty = TEXC_OFF / frame)
T_probe = T_true;
if S.probe.SELF_HEAT
    duty = S.timing.TEXC_OFF / S.timing.TFRAME;
    R1 = S.div.R1L + S.mux.RON_EXC;  R1H = S.div.R1H + S.mux.RON_EXC;
    for it = 1:5
        R = probe_true_R(T_probe, R25, B, S.probe.C3);
        Rtop = R1 * (rng == 0) + R1H * (rng == 1);
        Rc = 2 * S.cable.RCAB_M * S.cable.LEN + S.fault.RBAD;
        I = S.supply.VLDO * (1 + S.supply.LDO_ERR) ./ (Rtop + Rc + R);
        P = I.^2 .* R * duty;
        P(S.fault.OPEN > 0 | S.fault.SHORT > 0) = 0;
        T_probe = T_true + P ./ S.probe.DELTA;
    end
end
R_probe = probe_true_R(T_probe, R25, B, S.probe.C3);
end

function r = auto_range(R, S, prev)
% hysteresis: above R_TO_HI -> R1H, below R_TO_LO -> R1L, in between keep the previous range
r = prev;
r(R > S.probe.R_TO_HI) = 1;
r(R < S.probe.R_TO_LO) = 0;
end
