function R = rw_tc5_faults(P)
out = fullfile(P.out, 'TC5_faults');
st = rw_style();
S0 = rw_setup(P, 'field', 'field');
S0 = rw_channels(S0, P.PROBE_R25 * ones(1, 3), P.PROBE_B);
A = rw_adc('make', S0.adc);
TF = S0.timing.TFRAME;
R.summary = {}; srows = {};
for ifl = 1:numel(P.TC5.FAULTS)
    fd = P.TC5.FAULTS{ifl};
    T = fd.T;
    nF = P.TC5.BASE + fd.frames + P.TC5.REC;
    phase = [zeros(1, P.TC5.BASE) ones(1, fd.frames) 2 * ones(1, P.TC5.REC)];
    fprintf('\n[TC5] %s on CH2 (LTspice every frame)\n', fd.label);
    [Tfw, Trp, RNG, FLG, BF, Lf] = run_seq(S0, P, A, fd, T, phase, ifl, true);
    [~, Tnf] = run_seq(S0, P, A, fd, T, phase, ifl, false);
    t = (0:nF - 1)' * TF;
    fi = find(phase == 1); ri = find(phase == 2);
    asserted = find(FLG(fi, 2) == fd.expect, 1);
    if fd.expect == 0, ok_assert = true; af = NaN; else, ok_assert = ~isempty(asserted) && asserted <= 2; af = firstor(asserted); end
    wrong = abs(Trp(:, 2) - T(2)) > P.PASS_LIMIT & ~isnan(Trp(:, 2));
    ok_novalue = ~any(wrong);
    rec = find(FLG(ri, 2) == 0 & abs(Trp(ri, 2) - T(2)) <= P.PASS_LIMIT, 1);
    ok_rec = ~isempty(rec) && rec <= P.TC5.REC_MAX && all(FLG(ri(rec:end), 2) == 0);
    adj = max(max(abs(Trp(:, [1 3]) - Tnf(:, [1 3]))));
    ok_adj = adj <= P.TC5.ADJ_LIMIT && all(all(FLG(:, [1 3]) == 0)) && ~any(BF);
    pass = ok_assert && ok_novalue && ok_rec && ok_adj;
    srows(end + 1, :) = {fd.label, rw_flagname(fd.expect), af, double(ok_assert), sum(wrong), firstor(rec), adj, double(ok_adj), double(pass)};
    fprintf('   expected %s: frame %g (%s) | wrong values reported: %d | recovered in frame %g (%s) | neighbours moved %.4f degC (%s)\n', ...
        rw_flagname(fd.expect), af, rw_pf(ok_assert), sum(wrong), firstor(rec), rw_pf(ok_rec), adj, rw_pf(ok_adj));
    if fd.expect > 0, R.summary(end + 1, :) = rw_row('TC5', fd.label, sprintf('%s flag in fault frame (limit 2)', rw_flagname(fd.expect)), af, 2, ok_assert); end
    R.summary(end + 1, :) = rw_row('TC5', fd.label, 'wrong temperatures reported', sum(wrong), 0, ok_novalue);
    R.summary(end + 1, :) = rw_row('TC5', fd.label, 'recovery frame after removal', firstor(rec), P.TC5.REC_MAX, ok_rec);
    R.summary(end + 1, :) = rw_row('TC5', fd.label, 'neighbour CH1/CH3 shift (degC)', adj, P.TC5.ADJ_LIMIT, ok_adj);

    h = rw_fig(sprintf('TC5 %s', fd.name), 1400, 1100);
    tm = t * 1e3; f0 = tm(fi(1)) - 5; f1 = tm(fi(end)) + 5;
    subplot(4, 1, 1); hold on;
    lo = min([T(2) - 20; Tfw(isfinite(Tfw(:, 2)), 2)]); lo = max(lo, -60); hi = max([T(2) + 5; min(Tfw(isfinite(Tfw(:, 2)), 2), 400)]);
    patch([f0 f1 f1 f0], [lo lo hi hi], [1 0.9 0.9], 'EdgeColor', 'none');
    stairs([tm; tm(end) + 10], [T(2) * ones(nF, 1); T(2)], '-', 'Color', st.input, 'LineWidth', 2);
    plot(tm, Tfw(:, 2), 'o', 'Color', st.nodata, 'MarkerSize', 6);
    plot(tm, Trp(:, 2), 's', 'Color', st.output, 'MarkerFaceColor', st.output, 'MarkerSize', 7);
    nn = find(isnan(Trp(:, 2)));
    if ~isempty(nn), plot(tm(nn), T(2) * ones(size(nn)), 'x', 'Color', [0.2 0.2 0.2], 'MarkerSize', 12, 'LineWidth', 2); end
    grid on; box on; ylim([lo hi]); ylabel('degC');
    title(sprintf('CH2 (faulted): %s', fd.label));
    lg = {'fault active', 'input: probe temperature', 'raw firmware result (not reported)', 'output: reported value'};
    if ~isempty(nn), lg{end + 1} = 'no value reported (fault flag)'; end
    legend(lg, 'Location', 'eastoutside');
    subplot(4, 1, 2); hold on;
    for k = [1 3]
        c = st.pal(1 + (k == 3), :);
        plot(tm, Trp(:, k) - T(k), st.mk{1 + (k == 3)}, 'Color', c, 'MarkerSize', 6);
        plot(tm, Trp(:, k) - Tnf(:, k), [st.mk{1 + (k == 3)} '-'], 'Color', c, 'MarkerFaceColor', c, 'MarkerSize', 6, 'LineWidth', 1.4);
    end
    rw_limits(tm([1 end]), P.TC5.ADJ_LIMIT, st.limit);
    ylim([-0.3 0.3]); grid on; box on; ylabel('degC');
    title(sprintf('Healthy neighbours CH1 (%g degC), CH3 (%g degC): shift caused by the CH2 fault (filled) must stay inside +-%.1f degC (dashed)', T(1), T(3), P.TC5.ADJ_LIMIT));
    legend({'CH1 output - input (static error)', 'CH1 shift caused by the fault', 'CH3 output - input (static error)', 'CH3 shift caused by the fault'}, 'Location', 'eastoutside');
    subplot(4, 1, 3); hold on;
    for f = 1:nF
        for k = 1:3
            c = st.held; if FLG(f, k) >= 4, c = st.output; elseif FLG(f, k) > 0, c = st.pal(2, :); end
            text(tm(f), 4 - k, rw_flagname(FLG(f, k)), 'HorizontalAlignment', 'center', 'Color', c, 'FontSize', 7, 'Rotation', 90);
        end
    end
    xlim([tm(1) - 5 tm(end) + 5]); ylim([0.4 3.6]); set(gca, 'YTick', 1:3, 'YTickLabel', {'CH3', 'CH2', 'CH1'}); grid on; box on;
    title('Firmware flag per frame (green OK, orange retry / re-range, red fault)');
    subplot(4, 1, 4); hold on;
    for k = 1:3, stairs(tm, RNG(:, k) + 0.06 * (k - 2), '-', 'Color', st.pal(k, :), 'LineWidth', 1.8); end
    set(gca, 'YTick', [0 1], 'YTickLabel', {'R1L', 'R1H'}); ylim([-0.3 1.3]); grid on; box on;
    xlabel('time (ms), one point per 10 ms frame'); ylabel('range'); legend({'CH1', 'CH2', 'CH3'}, 'Location', 'eastoutside');
    rw_tag(h, P, 'TC5 - Fault injection and recovery', fd.label);
    rw_save(h, fullfile(out, sprintf('tc5_%s_in_out_vs_time.png', fd.name)));
    if ~isempty(Lf)
        h = rw_fig(sprintf('TC5 %s wave', fd.name), 1400, 700);
        subplot(2, 1, 1); plot(Lf.t * 1e3, Lf.vadc, '-', 'Color', st.probe, 'LineWidth', 1.2); grid on; box on;
        ylabel('V(ADC_TA) (V)'); title('LTspice: ADC pin, first fault frame (slots CH1, CH2, CH3, 63.4R, 93.1k, 698R)');
        subplot(2, 1, 2); plot(Lf.t * 1e3, Lf.v33, '-', 'Color', st.output, 'LineWidth', 1.2); grid on; box on;
        ylabel('V(3V3_A) = VREF+ (V)'); xlabel('time in frame (ms)'); title('LTspice: excitation / reference rail');
        rw_tag(h, P, 'TC5 - Fault injection and recovery', [fd.label ' - LTspice waveform']);
        rw_save(h, fullfile(out, sprintf('tc5_%s_ltspice_waveform.png', fd.name)));
    end
    rw_csv(fullfile(out, sprintf('tc5_%s_frames.csv', fd.name)), {'t_ms', 'phase', 'CH1_out_C', 'CH1_flag', 'CH2_in_C', 'CH2_raw_C', ...
        'CH2_out_C', 'CH2_flag', 'CH2_range', 'CH3_out_C', 'CH3_flag', 'bank_fault'}, ...
        [num2cell(tm) num2cell(phase') num2cell(Trp(:, 1)) arrayfun(@rw_flagname, FLG(:, 1), 'UniformOutput', false) ...
         num2cell(T(2) * ones(nF, 1)) num2cell(Tfw(:, 2)) num2cell(Trp(:, 2)) arrayfun(@rw_flagname, FLG(:, 2), 'UniformOutput', false) ...
         arrayfun(@rw_rname, RNG(:, 2), 'UniformOutput', false) num2cell(Trp(:, 3)) arrayfun(@rw_flagname, FLG(:, 3), 'UniformOutput', false) num2cell(double(BF))]);
end
rw_csv(fullfile(out, 'tc5_summary.csv'), {'fault', 'expected_flag', 'flag_in_fault_frame', 'flag_ok', 'wrong_values_reported', ...
    'recovery_frame', 'neighbour_shift_C', 'neighbours_ok', 'pass'}, srows);
end

function [Tfw, Trp, RNG, FLG, BF, Lf] = run_seq(S0, P, A, fd, T, phase, ifl, withfault)
fs = 2^S0.adc.bits; n = S0.adc.nsamp; Vx = S0.supply.VLDO * (1 + S0.supply.LDO_ERR);
Tconv = (S0.adc.smp_cycles + S0.adc.conv_cycles) / S0.adc.fadc;
tslot = S0.timing.TSETTLE + (0:n - 1)' * Tconv + S0.adc.smp_cycles / S0.adc.fadc;
R25t = S0.probe.R25 .* (1 + S0.probe.R25_TOL);  Bt = S0.probe.B .* (1 + S0.probe.B_TOL);
nF = numel(phase);
Rp0 = rw_probe_R(T, R25t, Bt, S0.probe.C3);
rng = double(Rp0 > S0.probe.R_TO_HI);
rand('state', 50 + ifl); randn('state', 50 + ifl);
refbuf = []; ref_stored = [];
Tfw = nan(nF, 3); Trp = nan(nF, 3); RNG = nan(nF, 3); FLG = zeros(nF, 3); BF = false(nF, 1);
Lf = []; last = nan(1, 3);
for f = 1:nF
    S = S0; Rp = Rp0; burst = false;
    if phase(f) == 1 && withfault
        switch fd.name
            case {'open', 'intermittent'}, Rp(2) = P.TC5.OPEN_R;
            case 'short',   Rp(2) = P.TC5.SHORT_R;
            case 'battery', S.fault.FV(2) = 1; S.fault.VFAULT = P.TC5.VBAT; S.fault.RFV = 1;
            case 'burst',   burst = true;
        end
    end
    Rx = rw_cable_extra(S, T);
    L = rw_ltspice(S, Rp, rng, Rx);
    if phase(f) == 1 && withfault && isempty(Lf), Lf = L; end
    mc = zeros(1, 3); rawsat = false(1, 3);
    for k = 1:3
        R1top = (rng(k) == 0) * S.board.R1L(k) + (rng(k) == 1) * S.board.R1H(k) + S.mux.RON_EXC;
        Rloop = Rp(k) + 2 * S.cable.RCAB_M * S.cable.LEN(k) + Rx(k);
        vemi = rw_interference(S, R1top, Rloop, (f - 1) * S.timing.TFRAME + (k - 1) * S.timing.TSLOT + tslot, S.emi.seed * 100003 + f);
        u = (L.q(:, k) + vemi / Vx) * fs;
        if burst && k == 2
            ib = tslot >= P.TC5.BURST_AT & tslot < P.TC5.BURST_AT + P.TC5.BURST_LEN;
            u(ib) = u(ib) + P.TC5.BURST_V / Vx * fs * exp(-(tslot(ib) - P.TC5.BURST_AT) / (P.TC5.BURST_LEN / 3));
        end
        r = rw_adc('convert', A, u, S.adc.lf_noise_lsb * randn);
        mc(k) = r.total * 2^S.adc.ovs_shift / n;
        rawsat(k) = any(r.codes <= 0 | r.codes >= fs - 1);
    end
    rc = zeros(1, 3);
    for j = 1:3
        r = rw_adc('convert', A, L.q(:, 3 + j) * fs, S.adc.lf_noise_lsb * randn); rc(j) = r.total * 2^S.adc.ovs_shift / n;
    end
    if isempty(ref_stored), ref_stored = rw_adc('static', A, fs * mean(L.q(:, 4:6), 1)); end
    refbuf = [refbuf; rc]; if size(refbuf, 1) > S.fw.ref_frames, refbuf(1, :) = []; end
    F = rw_firmware(S, A, mc, mean(refbuf, 1), ref_stored, rng);
    [fl, nxt] = rw_fw_step(S, F, rawsat, rng);
    Tfw(f, :) = F.T; RNG(f, :) = rng; BF(f) = F.bank_fault; FLG(f, :) = fl.code;
    last(fl.valid) = F.T(fl.valid);
    Trp(f, :) = last; Trp(f, fl.fault) = NaN;
    if withfault
        fprintf('   frame %2d %-8s CH2 %-11s %s -> %s | CH1 %.3f  CH3 %.3f degC\n', f, rw_phname(phase(f)), ...
            rw_flagname(fl.code(2)), rw_rname(rng(2)), rw_rname(nxt(2)), F.T(1), F.T(3));
    end
    rng = nxt;
end
end

function v = firstor(x)
if isempty(x), v = NaN; else, v = x(1); end
end
