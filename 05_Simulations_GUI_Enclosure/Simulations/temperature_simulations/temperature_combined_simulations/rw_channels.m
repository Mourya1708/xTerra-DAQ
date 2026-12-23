function S = rw_channels(S, R25, B)
N = max(numel(R25), numel(B));
R25 = R25(:)' .* ones(1, N);  B = B(:)' .* ones(1, N);
S.N = N;
S.probe.R25 = R25;  S.probe.B = B;
s0 = rand('state'); rand('state', 4242);
sg = sign(rand(1, N) - 0.5); sg(sg == 0) = 1;
uR = 2 * rand(1, N) - 1;  uB = 2 * rand(1, N) - 1;  uC = randn(1, N);
rand('state', s0);
if strcmp(S.corner, 'worst')
    S.probe.R25_TOL = S.tol.probe * sg;  S.probe.B_TOL = -S.tol.probe * sg;
else
    S.probe.R25_TOL = S.tol.probe * uR;  S.probe.B_TOL = S.tol.probe * uB;
end
S.probe.C3 = S.fw.C3_TABLE * S.tol.c3_scale * (1 + S.tol.c3_spread * uC);
S.probe.DELTA = 0.9e-3 * S.tol.delta * ones(1, N);
S.fw.model = repmat({S.fw.model_name}, 1, N);
S.fw.DELTA = 0.9e-3 * ones(1, N);
S.cable.LEN = S.cable.LEN0 * ones(1, N);
s0 = randn('state'); randn('state', S.cable.SEED);
e = S.cable.RCAB_MEAS_ERR * randn(1, N);
randn('state', s0);
S.fw.RCAB_STORED = 2 * S.cable.RCAB_M * S.cable.LEN + e;
dTb = S.board.T_OP - S.board.T_CAL;
s0 = rand('state'); rand('state', S.div.R1_SEED);
tolL = S.div.R1_TOL * (2 * rand(1, max(N, 3) + 3) - 1);  tolH = S.div.R1_TOL * (2 * rand(1, max(N, 3)) - 1);
rand('state', S.div.TCR_SEED);
tcrL = S.div.TCR * (2 * rand(1, max(N, 3) + 3) - 1);  tcrH = S.div.TCR * (2 * rand(1, max(N, 3)) - 1);
tcrR = S.div.TCR * (2 * rand(1, 3) - 1);
rand('state', s0);
nn = max(N, 3);
S.board.R1L  = S.div.R1L * (1 + tolL(1:nn) + tcrL(1:nn) * dTb);
S.board.R1H  = S.div.R1H * (1 + tolH(1:nn) + tcrH(1:nn) * dTb);
S.board.R1Lref = S.div.R1L * (1 + tolL(nn + 1:nn + 3) + tcrL(nn + 1:nn + 3) * dTb);
S.board.RREF = S.div.RREF .* (1 + S.div.REF_ERR + tcrR * dTb);
S.fault.OPEN = zeros(1, 3); S.fault.SHORT = zeros(1, 3); S.fault.RBAD = zeros(1, 3);
S.fault.RLEAK = 1e15 * ones(1, 3); S.fault.FV = zeros(1, 3);
end
