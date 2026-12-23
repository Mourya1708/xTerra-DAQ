function [names, dens, H0] = frontend_noise(ch, f, d)
%FRONTEND_NOISE  Hand model of the front-end noise at the ADC input, source by source.
%   [names, dens, H0] = frontend_noise('I' or 'V', f, d)
%   dens(k,:) = noise density (V/rtHz) at the ADC input from source k, both legs combined
%   (the two legs are uncorrelated, so their powers add).
%   Resistors: thermal noise current sqrt(4kT/R) across each resistor.
%   FDA: input voltage noise d.fda.en (flat) and input current noise d.fda.in at each input.
%   Nodes that are ideal voltage sources (shunt taps, bus node, FDA outputs) absorb current,
%   so a resistor end on such a node is treated as grounded for its noise injection.
kT4 = 4*1.380649e-23*300;
if ch == 'I'
    [~, k] = fe_current(1e3, d, struct('Ishunt', 1));
    c = d.I;
    % {name, R, nodes leg +, nodes leg -}   (0 = node held by an ideal source)
    R = { 'R1 (series, 10 ohm)', c.R1,  [0 k.AP], [0 k.AN]
          'R3 (pole 1, 20 ohm)', c.R3,  [k.AP k.BP], [k.AN k.BN]
          'R5 (MFB input, 20 ohm)', c.R5, [k.BP k.XP], [k.BN k.XN]
          'R7 (feedback, 536 ohm)', c.R7, [k.BP 0], [k.BN 0]
          'R10 (pole 3, 49.9 ohm)', c.R10, [0 k.QP], [0 k.QN]
          'R36 (ADC input, 10 ohm)', c.R36, [k.QP k.IP], [k.QN k.IN] };
    solve = @(fx, inj) fe_current(fx, d, inj);
    H0 = abs(fe_current(1, d, struct('Ishunt', 1)));
else
    [~, ~, k] = fe_voltage(1e3, d, struct('Vbus', 1));
    c = d.V;
    R = { 'Divider top leg (4 x 4.99k)', c.Rdiv, [0 k.P1; k.P1 k.P2; k.P2 k.P3; k.P3 k.TP], []
          'Divider bottom leg (4 x 4.99k)', c.Rdiv, [0 k.N1; k.N1 k.N2; k.N2 k.N3; k.N3 k.TN], []
          'R17 (top tap, 1k)', c.R17, [k.TP 0], []
          'R54 + R25 (offset pair)', 0, [], []
          'R18 (MFB input, 1k)', c.R18, [k.TP k.AP], [k.TN k.AN]
          'R19 (MFB, 499 ohm)', c.R19, [k.AP k.XP], [k.AN k.XN]
          'R20 (feedback, 2.87k)', c.R20, [k.AP 0], [k.AN 0]
          'R29 (pole 3, 49.9 ohm)', c.R29, [0 k.QP], [0 k.QN]
          'R31 (ADC input, 10 ohm)', c.R31, [k.QP k.IP], [k.QN k.IN] };
    solve = @(fx, inj) fe_voltage(fx, d, inj);
    H0 = abs(fe_voltage(1, d, struct('Vbus', 1)));
end
nR = size(R,1);
names = [R(:,1); {'FDA voltage noise en'; 'FDA current noise in'}];
dens  = zeros(nR + 2, numel(f));
for j = 1:numel(f)
    rows = []; owner = [];
    for r = 1:nR
        if ch == 'V' && R{r,2} == 0          % offset pair: R54 to ground and R25 to VREF_OFS
            rows = [rows; k.TN 0 sqrt(kT4/c.R54); k.TN k.OF sqrt(kT4/c.R25); k.OF 0 sqrt(kT4/c.Rofs)];
            owner = [owner; r; r; r];
            continue
        end
        i = sqrt(kT4/R{r,2});
        legs = [R{r,3}; R{r,4}];
        for q = 1:size(legs,1)
            rows = [rows; legs(q,1) legs(q,2) i]; owner = [owner; r];
        end
    end
    rows = [rows; k.XP 0 d.fda.in; k.XN 0 d.fda.in]; owner = [owner; nR+2; nR+2];
    vout = solve(f(j), struct('Iab', rows, 'en_unit', 1));
    vout = vout(2:end);                       % column 1 is the (zero) signal
    p = abs(vout(1:end-1)).^2;
    for r = 1:nR+2, dens(r,j) = sqrt(sum(p(owner == r))); end
    dens(nR+1,j) = abs(vout(end))*d.fda.en;
end
end
