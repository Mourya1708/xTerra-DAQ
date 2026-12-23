function S = rw_setup(P, corner, profile)
S = rw_config();
S.run.folder = P.folder;
S.run.ltspice_exe = P.LTSPICE_EXE;
S.run.use_cache = P.USE_CACHE;
S.adcpin.KICK = double(P.LTSPICE_KICK);
S.supply.LDO_NOISE = 0;  S.supply.V5_NOISE = 0;
S.char.nR = P.CHAR_POINTS;  S.char.Rmin = 3;  S.char.Rmax = 3e6;
S.char.DQ_MAX = 0.01;
S.fw.fit = 'linear';
S.fw.avg_frames = P.FW_AVG_FRAMES;
S.fw.Q_OPEN = 0.998;
S.fw.R_SHORT_MAX = 25;
S.fw.ref_resid_max = 2;
S.fw.ref_drift_lsb_max = 8;
S.emi.phase_mode = 'coherent';
S.emi.F_OFFSET = 0;
S = rw_corner(S, corner, P);
if strcmpi(corner, 'ideal'), S = rw_profile(S, 'none', P); else, S = rw_profile(S, profile, P); end
end
