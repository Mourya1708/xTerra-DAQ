function [snr, sinad, enob] = enob_calc(vn, thd_dBc, vfs_rms)
%ENOB_CALC  SNR, SINAD and ENOB of a full-scale sine against rms noise vn (V).
%   SNR   = 20*log10(vfs_rms / vn)
%   SINAD = -10*log10(10^(-SNR/10) + 10^(THD/10))
%   ENOB  = (SINAD - 1.76) / 6.02
snr   = 20*log10(vfs_rms ./ vn);
sinad = -10*log10(10.^(-snr/10) + 10.^(thd_dBc/10));
enob  = (sinad - 1.76) / 6.02;
end
