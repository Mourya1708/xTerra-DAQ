function S = rw_profile(S, name, P)
switch lower(name)
    case 'none'
        noise = 0.50; rip = 0; emi = 0; hum = 0; hum2 = 0; ilk = 0;
    case 'field'
        F = P.FIELD;
        noise = F.ADC_NOISE_LSB; rip = F.RIPPLE_5V; emi = F.PWM_PICKUP; hum = F.HUM_50HZ; hum2 = F.HUM_100HZ;
        ilk = F.MUX_LEAK;
    otherwise
        error('Unknown profile ''%s'' (field, none).', name);
end
S.profile = lower(name);
S.adc.noise_lsb  = noise;
S.supply.RIP_A   = rip;  S.supply.RIP_F = 20e3;
S.emi.mode       = 'matlab';
S.emi.EMI_DIFF   = emi;
S.emi.EMI_F      = P.FIELD.PWM_FREQ;
S.emi.F_JITTER   = 1e-4;
S.emi.F_OFFSET   = P.FIELD.PWM_XTAL_PPM * 1e-6;
S.emi.MAINS_A    = hum;
S.emi.MAINS2_A   = hum2;
S.emi.MAINS_F    = P.FIELD.MAINS_F;
S.mux.ILK_EXC    = ilk;
S.mux.ILK_MEAS   = min(ilk, 0.5e-9);
S.cable.ILK_ESD  = ilk * 2 / 3;
end
