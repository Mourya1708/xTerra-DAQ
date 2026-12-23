function [vadc, v, nodes] = fe_voltage(f, d, inj)
%FE_VOLTAGE  Nodal solve of the voltage-channel front end at one frequency f (Hz); f = 0 gives DC.
%   inj.Vbus  : bus voltage (V) applied between BUS+ and BUS- (BUS- = battery minus = GND_SENSE)
%   inj.dc    : 1 to include the DC sources (VREF into the offset network, VOCM), 0 for small signal
%   inj.Iab   : N x 3 rows [a b i]: each row a separate current from node a to b (own output column)
%   inj.en_unit: if 1, one more column with a unit FDA input noise voltage only
%   inj.en    : FDA differential input noise voltage (V)
%   vadc = V(IN+) - V(IN-).
%   Topology: each leg 4 x (4.99k || 1 nF) from the bus to the tap TP / TN.
%   TP: R17 and C17 to ground.  TN: R54 and C24 to ground, R25 to VREF_OFS (100 ohm from VREF, 22 uF).
%   MFB per leg: tap -R18- A -R19- X(FDA in); R20: A to opposite output; C19: X to opposite output;
%   C18 between A nodes. Output -R29- Q (C29 between Q nodes) -R31- ADC input, C30 to ground.
c = d.V; s = 2i*pi*f;
k = struct('B',1,'P1',2,'P2',3,'P3',4,'TP',5,'N1',6,'N2',7,'N3',8,'TN',9,'OF',10, ...
           'AP',11,'AN',12,'XP',13,'XN',14,'OP',15,'ON',16,'QP',17,'QN',18,'IP',19,'IN',20);
nodes = k; n = 20; G = zeros(n); I = zeros(n,1);
Yd = 1/c.Rdiv + s*c.Cdiv;
chainP = [k.B k.P1 k.P2 k.P3 k.TP];  chainN = [0 k.N1 k.N2 k.N3 k.TN];
for j = 1:4
    G = mna_stamp(G, chainP(j), chainP(j+1), Yd);
    G = mna_stamp(G, chainN(j), chainN(j+1), Yd);
end
G = mna_stamp(G, k.TP, 0, 1/c.R17 + s*c.C17);
G = mna_stamp(G, k.TN, 0, 1/c.R54 + s*c.C24);
G = mna_stamp(G, k.TN, k.OF, 1/c.R25);
G = mna_stamp(G, k.OF, 0, 1/c.Rofs + s*c.Cofs);
G = mna_stamp(G, k.TP, k.AP, 1/c.R18);   G = mna_stamp(G, k.TN, k.AN, 1/c.R18);
G = mna_stamp(G, k.AP, k.AN, s*c.C18d);
G = mna_stamp(G, k.AP, k.XP, 1/c.R19);   G = mna_stamp(G, k.AN, k.XN, 1/c.R19);
G = mna_stamp(G, k.AP, k.ON, 1/c.R20);   G = mna_stamp(G, k.AN, k.OP, 1/c.R20);
G = mna_stamp(G, k.XP, k.ON, s*c.C19);   G = mna_stamp(G, k.XN, k.OP, s*c.C19);
G = mna_stamp(G, k.OP, k.QP, 1/c.R29);   G = mna_stamp(G, k.ON, k.QN, 1/c.R29);
G = mna_stamp(G, k.QP, k.QN, s*c.C29d);
G = mna_stamp(G, k.QP, k.IP, 1/c.R31);   G = mna_stamp(G, k.QN, k.IN, 1/c.R31);
G = mna_stamp(G, k.IP, 0, s*c.C30);      G = mna_stamp(G, k.IN, 0, s*c.C30);
isdc = 0; if isfield(inj,'dc'), isdc = inj.dc; end
I(k.OF) = I(k.OF) + isdc*d.Vref/c.Rofs;
vb = 0; if isfield(inj,'Vbus'), vb = inj.Vbus; end
G(k.B,:) = 0; G(k.B,k.B) = 1; I(k.B) = vb;
en = 0; if isfield(inj,'en'), en = inj.en; end
A0 = d.fda.A0;
G(k.OP,:) = 0; G(k.OP,[k.OP k.ON k.XP k.XN]) = [1 -1 -A0 A0]; I(k.OP) = -A0*en;
G(k.ON,:) = 0; G(k.ON,[k.OP k.ON]) = [1 1];               I(k.ON) = isdc*2*d.Vocm;
v = G\[I, extra_columns(G, k.OP, inj, A0)];
vadc = v(k.IP,:) - v(k.IN,:);
end
