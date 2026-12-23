function [vadc, nodes] = fe_current(f, d, inj)
%FE_CURRENT  Nodal solve of the current-channel front end at one frequency f (Hz).
%   inj.Ishunt : shunt current (A)            -> signal
%   inj.Iab    : N x 3 rows [a b i]: each row is a separate current i from node a to node b,
%                solved as its own column (outputs 2..N+1)
%   inj.en_unit: if 1, one more column with a unit FDA input noise voltage only
%   inj.en     : FDA differential input noise voltage (V)
%   vadc = V(IN+) - V(IN-), the differential voltage at the ADC input.
%   Topology per leg: shunt tap -R1- A -R3- B -R5- X(FDA in);  R7: B to opposite FDA output;
%   C3: X to opposite output;  output -R10- Q -R36- ADC input, C6 to ground.
%   Differential caps: C1 (A-A), C2 (B-B), C5 (Q-Q).
c = d.I; s = 2i*pi*f;
nodes = struct('SP',1,'AP',2,'BP',3,'XP',4,'OP',5,'QP',6,'IP',7, ...
               'SN',8,'AN',9,'BN',10,'XN',11,'ON',12,'QN',13,'IN',14);
k = nodes; n = 14; G = zeros(n); I = zeros(n,1);
legs = {[k.SP k.AP k.BP k.XP k.OP k.QP k.IP k.ON], [k.SN k.AN k.BN k.XN k.ON k.QN k.IN k.OP]};
for L = 1:2
    m = legs{L};   % m = [S A B X O Q IN Oopposite]
    G = mna_stamp(G, m(1), m(2), 1/c.R1);
    G = mna_stamp(G, m(2), m(3), 1/c.R3);
    G = mna_stamp(G, m(3), m(4), 1/c.R5);
    G = mna_stamp(G, m(3), m(8), 1/c.R7);
    G = mna_stamp(G, m(4), m(8), s*c.C3);
    G = mna_stamp(G, m(5), m(6), 1/c.R10);
    G = mna_stamp(G, m(6), m(7), 1/c.R36);
    G = mna_stamp(G, m(7), 0, s*c.C6);
end
G = mna_stamp(G, k.AP, k.AN, s*c.C1d);
G = mna_stamp(G, k.BP, k.BN, s*c.C2d);
G = mna_stamp(G, k.QP, k.QN, s*c.C5d);
Vd = 0; if isfield(inj,'Ishunt'), Vd = inj.Ishunt*(c.Rsh + s*c.Lsh); end
G(k.SP,:) = 0; G(k.SP,k.SP) = 1; I(k.SP) =  Vd/2;  % (column 1 = signal)     % Kelvin taps driven by the shunt voltage
G(k.SN,:) = 0; G(k.SN,k.SN) = 1; I(k.SN) = -Vd/2;
en = 0; if isfield(inj,'en'), en = inj.en; end
A0 = d.fda.A0;                                            % ideal FDA
G(k.OP,:) = 0; G(k.OP,[k.OP k.ON k.XP k.XN]) = [1 -1 -A0 A0]; I(k.OP) = -A0*en;
G(k.ON,:) = 0; G(k.ON,[k.OP k.ON]) = [1 1];               I(k.ON) = 0;
v = G\[I, extra_columns(G, k.OP, inj, A0)];
vadc = v(k.IP,:) - v(k.IN,:);
end
