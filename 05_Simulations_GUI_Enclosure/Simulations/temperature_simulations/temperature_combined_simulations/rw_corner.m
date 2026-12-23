function S = rw_corner(S, name, P)
S.corner = lower(name);
switch S.corner
    case 'ideal'
        S.fw.model_name = 'exact';  S.fw.cal_err = 0;
        S.tol.probe = 0;  S.tol.c3_spread = 0;  S.tol.c3_scale = 1;
        S.div.R1_TOL = 0;  S.div.REF_ERR = [0 0 0];  S.div.TCR = 0;  S.board.T_OP = 25;
        S.opa.VOS = 0;  S.opa.VOS_XOVER = 0;
        S.adc.offset_lsb = 0; S.adc.gain_lsb = 0; S.adc.inl_lsb = 0; S.adc.dnl_sigma = 0;
        S.adc.wide_codes = []; S.adc.inl_drift_lsb = 0; S.adc.lf_noise_lsb = 0; S.adc.fix_err_lsb = 0;
        S.supply.LDO_ERR = 0;  S.supply.IDDA_SW = 0;
        S.cable.LEN0 = 1;  S.cable.HOT_FRAC = 0;  S.cable.R_CONTACT = 0;  S.cable.RCAB_MEAS_ERR = 0;
        S.tol.delta = 1;
    case 'field'
        S.fw.model_name = 'maker';  S.fw.cal_err = 0.05;
        S.tol.probe = 0.01;  S.tol.c3_spread = 0.12;  S.tol.c3_scale = 1;
        S.div.R1_TOL = 0.001;  S.div.REF_ERR = [0.0005 -0.0008 0.0006];
        S.div.TCR = 25e-6;  S.board.T_OP = P.FIELD.BOARD_T;
        S.div.R2 = 4700 * 1.005;  S.div.C1 = 470e-12 * 1.02;
        S.opa.VOS = 0.3e-3;  S.opa.OPA_GBW = 9e6;  S.opa.OPA_SR = 5.85e6;
        S.adc.offset_lsb = 3.0; S.adc.gain_lsb = -3.5; S.adc.inl_lsb = 2.0; S.adc.inl_shape = 'mixed';
        S.adc.dnl_sigma = 0.25;  S.adc.wide_codes = [2048 1];
        S.adc.lf_noise_lsb = 0.02;
        S.adc.table_mode = 'fixture';  S.adc.fix_n = 24;  S.adc.fix_err_lsb = 0.1;
        S.adc.inl_drift_lsb = 0.3;
        S.supply.LDO_ERR = -0.003;  S.supply.IDDA_SW = 0.5e-3;
        S.cable.LEN0 = P.FIELD.CABLE_M;  S.cable.HOT_FRAC = 0.15;  S.cable.R_CONTACT = 0.01;  S.cable.RCAB_MEAS_ERR = 0.01;
        S.tol.delta = 0.95;
    otherwise
        error('Unknown corner ''%s'' (ideal, field).', name);
end
end
