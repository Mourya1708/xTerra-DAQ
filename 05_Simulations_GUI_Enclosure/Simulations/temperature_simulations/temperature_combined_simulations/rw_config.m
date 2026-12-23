function S = rw_config()

N = 3;

S.run.ltspice_exe = 'C:\Program Files\ADI\LTspice\LTspice.exe';
S.run.run_ltspice = true;
S.run.use_raw     = true;
S.run.ascii_raw   = false;
S.run.make_plots  = true;
S.run.tag         = 'run';
S.run.pass_limit  = 0.4;
S.run.res_limit   = 0.2;
S.run.seed        = 1;

S.timing.TSTART   = 1e-3;
S.timing.TSLOT    = 625e-6;
S.timing.TFRAME   = 10e-3;
S.timing.TSETTLE  = 100e-6;
S.timing.TEXC_OFF = 600e-6;
S.timing.TEN_DLY  = 50e-9;
S.timing.TMAXSTEP = 100e-9;

S.supply.V5_NOM   = 5.0;
S.supply.RIP_A    = 0;
S.supply.RIP_F    = 20e3;
S.supply.V5_NOISE = 0;
S.supply.RFB_DC   = 0.15;
S.supply.LFB      = 1e-6;
S.supply.RFB_HF   = 600;
S.supply.R_179    = 1;
S.supply.C_101    = 10e-6;   S.supply.ESR_C101 = 5e-3;
S.supply.VLDO     = 3.3;
S.supply.LDO_ERR  = 0;
S.supply.LDO_ROUT = 60e-3;
S.supply.LDO_L    = 1.6e-6;
S.supply.LDO_RD   = 0.5;
S.supply.LDO_PSRR_DB = 50;
S.supply.LDO_NOISE = 0;
S.supply.LDO_NBW   = 1e6;
S.supply.C_104    = 4.7e-6;  S.supply.ESR_C104 = 5e-3;
S.supply.C_151    = 1e-6;
S.supply.C_152    = 100e-9;
S.supply.IDDA     = 1e-3;
S.supply.IDDA_SW  = 0;

S.div.R1L     = 2000;
S.div.R1H     = 10000;
S.div.R1_TOL  = 0;
S.div.R1_SEED = 7;
S.div.R2      = 4700;
S.div.C1      = 470e-12;
S.div.RREF    = [63.4 93.1e3 698];
S.div.REF_ERR = [0 0 0];
S.div.TCR     = 0;
S.div.TCR_SEED = 11;

S.board.T_CAL = 25;
S.board.T_OP  = 25;

S.mux.RON_EXC = 5;     S.mux.CS_EXC = 13e-12;  S.mux.CD_EXC = 76e-12;  S.mux.QINJ_EXC = 9e-12;
S.mux.ILK_EXC = 0;
S.mux.RON_MEAS = 4;    S.mux.CS_MEAS = 7e-12;  S.mux.CD_MEAS = 65e-12; S.mux.QINJ_MEAS = 7e-12;
S.mux.ILK_MEAS = 0;

S.cable.LEN    = ones(1, N);
S.cable.RCAB_M = 0.0842;
S.cable.CCAB_M = 50e-12;
S.cable.CESD   = 0.5e-12;
S.cable.ILK_ESD = 10e-9;
S.cable.HOT_FRAC  = 0;
S.cable.TC_CU     = 0.00393;
S.cable.R_CONTACT = 0;
S.cable.RCAB_MEAS_ERR = 0;
S.cable.SEED = 21;

S.probe.T_set   = [0 100 200];
S.probe.R25     = 10e3 * ones(1, N);
S.probe.B       = 3950 * ones(1, N);
S.probe.R25_TOL = zeros(1, N);
S.probe.B_TOL   = zeros(1, N);
S.probe.C3      = 5.7e-8 * ones(1, N);
S.probe.DELTA   = 0.9e-3 * ones(1, N);
S.probe.SELF_HEAT = true;
S.probe.RANGE   = repmat({'AUTO'}, 1, N);
S.probe.R_TO_HI = 5.4e3;
S.probe.R_TO_LO = 3.6e3;
S.probe.PREV_RANGE = zeros(1, N);

S.spike.on       = false;
S.spike.T_before = [25 25 25];
S.spike.tau      = 0;
S.spike.t_after  = 10e-3;
S.spike.frame    = 1;

S.fault.OPEN  = zeros(1, N);
S.fault.SHORT = zeros(1, N);
S.fault.RBAD  = zeros(1, N);
S.fault.RLEAK = 1e15 * ones(1, N);
S.fault.FV    = zeros(1, N);
S.fault.VFAULT = 12;
S.fault.RFV    = 1;
S.fault.RSHORT = 0.1;

S.emi.EMI_DIFF = 0;
S.emi.EMI_F    = 20e3;
S.emi.mode     = 'matlab';
S.emi.HARM     = [1 3 5];
S.emi.HARM_A   = [1 1/3 1/5];
S.emi.F_JITTER = 0;
S.emi.MAINS_A  = 0;
S.emi.MAINS_F  = 50;
S.emi.seed     = 31;
S.emi.phase_mode = 'random';

S.opa.OPA_5V    = 1;
S.opa.VOS       = 0.3e-3;
S.opa.VOS_XOVER = 0.5e-3;
S.opa.OPA_XOVER = 1.4;
S.opa.OPA_GBW   = 10e6;
S.opa.OPA_AOL   = 1e5;
S.opa.OPA_GM    = 1e-3;
S.opa.OPA_SR    = 6.5e6;
S.opa.OPA_P2    = 15e6;
S.opa.OPA_VSW   = 0.02;
S.opa.OPA_ROUT  = 100;
S.opa.OPA_IQ    = 0.54e-3;

S.adcpin.RISO     = 33;
S.adcpin.CADC_PIN = 1e-9;
S.adcpin.KICK     = 0;
S.adcpin.CSAMP_ADC = 3e-12;
S.adcpin.RSW_ADC  = 1500;
S.adcpin.CDITH    = 1e-15;
S.adcpin.DITH_A   = 0;
S.adcpin.DITH_F   = 10e3;

S.adc.bits        = 12;
S.adc.fadc        = 64e6;
S.adc.smp_cycles  = 12.5;
S.adc.conv_cycles = 12.5;
S.adc.nsamp       = 1280;
S.adc.ovs_ratio   = 16;
S.adc.ovs_shift   = 0;
S.adc.offset_lsb  = 3.0;
S.adc.gain_lsb    = -3.5;
S.adc.inl_lsb     = 2.0;
S.adc.inl_shape   = 'mixed';
S.adc.dnl_sigma   = 0.25;
S.adc.wide_codes  = [];
S.adc.noise_lsb   = 0.60;
S.adc.vref_mode   = 'sim';
S.adc.seed        = 1;
S.adc.mc_runs     = 50;
S.adc.lin_table   = true;
S.adc.lin_resid   = 0.25;
S.adc.lin_noise_lsb = 0.03;
S.adc.table_mode  = 'fixture';
S.adc.fix_n       = 24;
S.adc.fix_err_lsb = 0.1;
S.adc.fix_interp  = 'pchip';
S.adc.fix_span    = [0.02 0.98];
S.adc.inl_drift_lsb = 0;
S.adc.lf_noise_lsb  = 0;

S.fw.fit        = 'linear';
S.fw.ref_frames = 8;
S.fw.model      = repmat({'maker'}, 1, N);
S.fw.C3_TABLE   = 5.7e-8;
S.fw.cal_points = [25 110 190];
S.fw.cal_err    = 0.05;
S.fw.R1L_EFF    = 2005;
S.fw.R1H_EFF    = 10005;
S.fw.RCAB_STORED = 2 * 0.0842 * ones(1, N);
S.fw.DELTA      = 0.9e-3 * ones(1, N);
S.fw.selfheat_correct = true;
S.fw.ref_resid_max  = 2;
S.fw.ref_drift_max  = 0.005;
S.fw.open_T  = -30;
S.fw.short_T = 215;
S.fw.avg_frames = 1;
S.fw.pass_on  = 'worst_frame';
end
