function R = rw_probe_R(T, R25, B, C3)
T0 = 298.15;
y = 1 ./ (T + 273.15) - 1 / T0;
x = B .* y;
if any(C3(:) ~= 0)
    for it = 1:30
        f  = C3 .* x.^3 + x ./ B - y;
        df = 3 * C3 .* x.^2 + 1 ./ B;
        x  = x - f ./ df;
    end
end
R = R25 .* exp(x);
end
