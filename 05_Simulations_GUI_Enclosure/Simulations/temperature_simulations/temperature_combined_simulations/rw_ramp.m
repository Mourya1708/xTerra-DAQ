function Tm = rw_ramp(t, T0, T1, rate, ts)
if isinf(rate)
    Tm = T0 + (T1 - T0) * (t >= ts);
else
    tr = abs(T1 - T0) / rate;
    Tm = T0 + (T1 - T0) * min(max((t - ts) / tr, 0), 1);
end
end
