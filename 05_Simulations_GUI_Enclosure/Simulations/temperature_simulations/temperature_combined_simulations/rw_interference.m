function v = rw_interference(S, R1top, Rloop, tabs, frame_seed)
v = zeros(size(tabs));
coherent = strcmpi(S.emi.phase_mode, 'coherent');
if coherent, frame_seed = S.emi.seed; end
s0 = rand('state'); n0 = randn('state');
rand('state', frame_seed); randn('state', frame_seed);
g_div = R1top / (R1top + Rloop);
tau = (S.div.R2 + R1top * Rloop / (R1top + Rloop)) * S.div.C1;
if coherent, f0 = S.emi.EMI_F * (1 + S.emi.F_OFFSET); else, f0 = S.emi.EMI_F * (1 + S.emi.F_JITTER * randn); end
for h = 1:numel(S.emi.HARM)
    ph = 2 * pi * rand;
    f = f0 * S.emi.HARM(h);
    H = 1 / (1 + 1i * 2 * pi * f * tau);
    a = S.emi.EMI_DIFF * S.emi.HARM_A(h) * g_div * abs(H);
    if a ~= 0, v = v + a * sin(2 * pi * f * tabs + ph + angle(H)); end
end
ph1 = 2 * pi * rand;  ph2 = 2 * pi * rand;
if S.emi.MAINS_A ~= 0,  v = v + S.emi.MAINS_A  * g_div * sin(2 * pi * S.emi.MAINS_F * tabs + ph1); end
if S.emi.MAINS2_A ~= 0, v = v + S.emi.MAINS2_A * g_div * sin(2 * pi * 2 * S.emi.MAINS_F * tabs + ph2); end
rand('state', s0); randn('state', n0);
end
