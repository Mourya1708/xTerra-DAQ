function R = probe_true_R(T, R25, B, C3)
% probe_true_R  Resistance of a real NTC at T (degC): 1/T = 1/T0 + x/B + C3*x^3, x = ln(R/R25).
T0 = 298.15;
y = 1 ./ (T + 273.15) - 1 / T0;
x = B .* y;                                  % Beta solution as the start
if any(C3(:) ~= 0)
    for it = 1:30                            % Newton on C3*x^3 + x/B - y = 0
        f  = C3 .* x.^3 + x ./ B - y;
        df = 3 * C3 .* x.^2 + 1 ./ B;
        x  = x - f ./ df;
    end
end
R = R25 .* exp(x);
end
