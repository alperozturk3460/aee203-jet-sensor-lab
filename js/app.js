/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/app.js — Fixed-Timestep Simulation Loop (dt = 0.05 s), Clickable Metric Plot Drawer, Bilingual EN/TR & CSV Logger
 */

import { evaluateEngineCycle, ENGINE_MODULES } from './engineModel.js';
import { STATION_CONFIG, SENSOR_SPECS, SensorChannel, randomGaussian } from './sensorModel.js';
import { TurbojetSVG } from './svgEngine.js';
import { LabCharts } from './charts.js';
import { SensorVisualizer } from './sensorVisualizer.js';
import { runStaircaseCalibration, CalibrationChart } from './calibration.js';
import { renderTestProceduresTab } from './testProcedures.js';
import {
    REFERENCE_CONFIG,
    computeSteadyStateValidation,
    renderValidationTab
} from './validation.js';
import { setLang, t } from './i18n.js';

const DT = 0.05;           // Fixed discrete simulation step: 0.05 s (20 Hz)
const MAX_CSV_ROWS = 3000; // Capped in-memory CSV log buffer
const MAX_HISTORY = 400;   // Rolling 20 s buffer per metric so clicking any tile shows instant history

const SENSOR_NAME_KEYS = Object.freeze({
    'type-k': 'sensTypeKName',
    pt100: 'sensPt100Name',
    capacitive: 'sensCapName',
    bourdon: 'sensBourdonName',
    'strain-gauge': 'sensStrainName'
});

const SENSOR_SUMMARY_KEYS = Object.freeze({
    'type-k': 'sensSummaryTypeK',
    pt100: 'sensSummaryPt100',
    capacitive: 'sensSummaryCap',
    bourdon: 'sensSummaryBourdon',
    'strain-gauge': 'sensSummaryStrain'
});

const BRIDGE_LABEL_KEYS = Object.freeze({
    quarter: 'bridgeQuarterLabel',
    half: 'bridgeHalfLabel',
    full: 'bridgeFullLabel'
});

function createEmptyBuffers() {
    return {
        t0: [],
        p0: [],
        st5: [],
        st3: [],
        thrust: [],
        rpm: [],
        mdot: [],
        dt: [],
        dp: []
    };
}

const DEFAULT_ENGINE_CONFIG = Object.freeze({
    ...REFERENCE_CONFIG,
    inlet: 'pitot',
    stages: 5,
    igvAngle: 0,
    afterburner: false
});

const VIEW_STORAGE_KEY = 'aee203_view_mode';

const state = {
    running: true,
    simTime: 0,
    viewMode: 'experiment', // 'experiment' | 'validation'
    activeStation: 'st5',
    activeTab: 'tab-cutaway',
    saturationEnabled: true,
    emaCutoffHz: 0,       // Digital EMA low-pass cutoff (0 = Off, 1.5 = Light, 0.35 = Strong)
    testCellMode: false,  // Optional Engine Inertia (tau_spool = 1.2 s) & Micro-Turbulence (±0.35%)
    spoolThrottle: 80,
    turbFactor: 0,

    // On-demand clickable readout plot drawer state (closed by default so cutaway is the focus)
    openPlotMetric: null,
    history: createEmptyBuffers(),

    engine: { ...DEFAULT_ENGINE_CONFIG },

    channels: {
        t0: new SensorChannel('ntc'),
        p0: new SensorChannel('barometer'),
        st3: new SensorChannel('capacitive'),
        st5: new SensorChannel('type-k'),
        rpm: new SensorChannel('hall-rpm'),
        thrust: new SensorChannel('strain-gauge'),
        mdot: new SensorChannel('venturi'),
        dt: new SensorChannel('diff-tc'),
        dp: new SensorChannel('diff-p')
    },

    cycle: null,
    readings: {
        t0: null, p0: null, st3: null, st5: null,
        rpm: null, thrust: null, mdot: null, dt: null, dp: null
    },
    stepCapture: null,
    lastCalibration: null,
    csvLog: []
};

let svgEngine = null;
let charts = null;
let sensorVisualizer = null;
let calibrationChart = null;
let simTimerId = null;
let rafId = null;
let lastRafTs = 0;
let validationDirty = true;

const dom = {};

function fmtInt(n) {
    return Math.round(n).toLocaleString('en-US');
}

function getSensorLabel(sensorId) {
    return t(SENSOR_NAME_KEYS[sensorId] || sensorId);
}

function getStationCode(stationId) {
    if (stationId === 'st3') return t('st3Code');
    if (stationId === 'st5') return t('st5Code');
    return t('stThrustCode');
}

function getStationFullName(stationId) {
    if (stationId === 'st3') return t('st3Full');
    if (stationId === 'st5') return t('st5Full');
    return t('stThrustFull');
}

function cacheDom() {
    const ids = [
        'simTimeDisplay', 'logCountDisplay', 'activeChannelTag', 'statusToast',
        'btnSwitchToValHint',
        'engineSvgContainer', 'timeSeriesCanvas', 'stationProfileCanvas',
        'stationTableBody', 'validationContainer', 'modelTabContainer', 'testProceduresContainer',
        'calibrationCanvas', 'calibrationDevCanvas', 'calMetricsGrid', 'btnRunCalibration',
        'btnRunPause', 'btnStepInput', 'btnReset', 'btnExportCsv', 'selectLabPreset',
        'diagActiveName', 'readoutTrue', 'readoutMeas', 'readoutErr', 'readoutStatus',
        'sumT0', 'sumP0', 'sumP3', 'sumT5', 'sumRpm', 'sumThrust', 'sumMdot', 'sumDT', 'subDT', 'sumDP',
        'cardDevP3', 'cardDevT5', 'cardDevThrust',
        'livePlotDrawer', 'drawerPlotTitle', 'drawerPlotBadge', 'btnExportPng', 'btnClearPlot', 'btnClosePlotDrawer',
        'statRateWindow', 'statMeanVal', 'statBiasVal', 'statStdVal', 'statRmseVal', 'statDecompVal', 'statFsVal', 'statCiVal',
        'sensorVisualizerHost',
        'moduleInfoText', 'sensorGroupLabel', 'sensorSegGroup', 'bridgeMetaRow', 'sensorSummaryText',
        'sliderStages', 'valStages', 'sliderIgv', 'valIgv', 'chkAfterburner',
        'quadrantTrack', 'quadrantFill', 'quadrantHandle', 'valThrottle',
        'sliderAltitude', 'valAltitude', 'sliderIsaDev', 'valIsaDev', 'chkTestCell',
        'adcStepReadout', 'chkLag', 'chkHyst', 'chkSat',
        'btnSensorDefaults', 'sliderTau', 'valTau', 'sliderSigma', 'valSigma',
        'sliderOffset', 'valOffset', 'sliderDrift', 'valDrift', 'sliderHyst', 'valHyst',
        'btnQuickLoadRef', 'quickValRefBadge', 'quickValRefDetail',
        'quickValStepBadge', 'quickValStepDetail'
    ];
    for (const id of ids) {
        dom[id] = document.getElementById(id);
    }
}

function showToast(message, tone = 'info') {
    if (!dom.statusToast) return;
    dom.statusToast.textContent = message;
    dom.statusToast.className = `status-toast is-visible tone-${tone}`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
        dom.statusToast.classList.remove('is-visible');
    }, 3200);
}

/**
 * Step a single sensor channel, honoring the Range Saturation toggle without altering sensorModel.js.
 */
function stepChannel(ch, xTrue, ctx) {
    const factorySpec = SENSOR_SPECS[ch.sensorId];
    if (state.saturationEnabled) {
        ch.spec = factorySpec;
        return ch.step(xTrue, DT, ctx);
    }

    const savedAdc = ch.config.adcBits;
    ch.spec = { ...factorySpec, rangeMin: -1e9, rangeMax: 1e9 };
    ch.config.adcBits = 'ideal';
    const out = ch.step(xTrue, DT, ctx);
    ch.spec = factorySpec;
    ch.config.adcBits = savedAdc;

    if (savedAdc !== 'ideal') {
        const bits = parseInt(savedAdc, 10);
        if (Number.isFinite(bits) && bits > 0) {
            const qStep = (factorySpec.rangeMax - factorySpec.rangeMin) / Math.pow(2, bits);
            out.yMeas = factorySpec.rangeMin + Math.round((out.yMeas - factorySpec.rangeMin) / qStep) * qStep;
            out.qStep = qStep;
        }
    }
    out.absError = out.yMeas - xTrue;
    out.relErrorPct = Math.abs(xTrue) > 1e-9 ? (out.absError / Math.abs(xTrue)) * 100 : 0;
    out.isSaturated = false;
    out.isOverRange = false;
    out.isUnderRange = false;
    return out;
}

function pushBuf(arr, pt) {
    arr.push(pt);
    if (arr.length > MAX_HISTORY) arr.shift();
}

function recordHistoryBuffers() {
    for (const key of Object.keys(state.history)) {
        const r = state.readings[key];
        if (r) {
            pushBuf(state.history[key], { t: state.simTime, y1: r.xTrue, y2: r.yMeas });
        }
    }
}

function buildSensorContext(cycle) {
    const rho2 = cycle.T2 > 0 ? cycle.P2 / (287 * cycle.T2) : cycle.rho0;
    return {
        deltaT_ISA: state.engine.deltaT_ISA,
        rho2,
        P2_kPa: cycle.P2_kPa,
        emaCutoffHz: state.emaCutoffHz
    };
}

function initializeSteadyState() {
    state.spoolThrottle = state.engine.throttle;
    state.turbFactor = 0;
    state.cycle = evaluateEngineCycle(state.engine);
    const ctx = buildSensorContext(state.cycle);
    for (const stId of Object.keys(state.channels)) {
        const xTrue = STATION_CONFIG[stId].extractTrueValue(state.cycle);
        state.channels[stId].resetState(xTrue);
        state.readings[stId] = stepChannel(state.channels[stId], xTrue, ctx);
    }
    state.history = createEmptyBuffers();
    recordHistoryBuffers();
}

/**
 * Compute live statistical uncertainty metrics over the last N = 100 samples of the open plot.
 *   Mean (ȳ), Bessel-corrected Sample Std Dev (s), RMSE, %FS Error, and 95% CI (±1.96·s/√N).
 */
function updateLiveStatsStrip() {
    if (!state.openPlotMetric || !dom.statMeanVal) return;
    const buf = state.history[state.openPlotMetric];
    const ch = state.channels[state.openPlotMetric];
    const stCfg = STATION_CONFIG[state.openPlotMetric];
    if (!buf || buf.length === 0 || !ch || !stCfg) return;

    const slice = buf.slice(-100);
    const N = slice.length;
    const dec = stCfg.decimals;
    const unit = stCfg.unit;

    let sumY = 0;
    let sumX = 0;
    let sumSqErr = 0;
    for (let i = 0; i < N; i++) {
        sumY += slice[i].y2;
        sumX += slice[i].y1;
        const diff = slice[i].y2 - slice[i].y1;
        sumSqErr += diff * diff;
    }
    const mean = sumY / N;
    const meanTrue = sumX / N;
    // Systematic error (bias) and random spread (s): RMSE^2 ≈ bias^2 + s^2
    const bias = mean - meanTrue;

    let sumSqDev = 0;
    for (let i = 0; i < N; i++) {
        const d = slice[i].y2 - mean;
        sumSqDev += d * d;
    }
    const std = N > 1 ? Math.sqrt(sumSqDev / (N - 1)) : 0;
    const rmse = Math.sqrt(sumSqErr / N);
    const decompRms = Math.sqrt(bias * bias + std * std);
    const ci95 = N > 0 ? 1.96 * (std / Math.sqrt(N)) : 0;

    const last = slice[N - 1];
    const spec = SENSOR_SPECS[ch.sensorId];
    const fullScale = Math.max(1e-6, spec.rangeMax - spec.rangeMin);
    const pctFS = (Math.abs(last.y2 - last.y1) / fullScale) * 100;

    const fmtVal = (v, d = dec) =>
        Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

    const fsHz = Math.round(1 / DT);
    const winSec = (N * DT).toFixed(1);
    dom.statRateWindow.textContent = t('statRateWindowFmt', { fs: fsHz, n: N, sec: winSec });
    dom.statMeanVal.textContent = `${fmtVal(mean)} ${unit}`;
    dom.statBiasVal.textContent = `${bias >= 0 ? '+' : ''}${fmtVal(bias, Math.max(1, dec))} ${unit}`;
    dom.statStdVal.textContent = `${fmtVal(std, Math.max(1, dec))} ${unit}`;
    dom.statRmseVal.textContent = `${fmtVal(rmse, Math.max(1, dec))} ${unit}`;
    dom.statDecompVal.textContent = `${fmtVal(decompRms, Math.max(1, dec))} ${unit}`;
    dom.statFsVal.textContent = `${fmtVal(pctFS, 2)}%`;
    dom.statCiVal.textContent = `±${fmtVal(ci95, Math.max(1, dec))} ${unit}`;
}

/**
 * Task 1: Render live Measurement Chain, Wheatstone equations, and Model Limitations in the Model tab.
 */
function renderModelTab() {
    if (!dom.modelTabContainer) return;
    const ch = state.channels[state.activeStation];
    const spec = SENSOR_SPECS[ch.sensorId];
    const cfg = ch.config;
    const unit = spec.unit;
    const FS = spec.rangeMax - spec.rangeMin;
    const lsbText = cfg.adcBits === 'ideal'
        ? 'Ideal (∞-bit)'
        : `${cfg.adcBits}-bit · ${(FS / Math.pow(2, parseInt(cfg.adcBits, 10))).toFixed(3)} ${unit}`;
    const emaText = state.emaCutoffHz > 0
        ? `fc = ${state.emaCutoffHz} Hz (τ_f = ${(1 / (2 * Math.PI * state.emaCutoffHz)).toFixed(3)} s)`
        : 'OFF';

    // Live Wheatstone bridge values from Thrust channel (25,000 N FS)
    const rThrust = state.readings.thrust;
    const fVal = rThrust ? rThrust.xTrue : 0;
    const epsMicro = (Math.max(0, fVal) / 25000) * 1000;
    const bMode = state.channels.thrust.config.bridgeMode || 'quarter';
    const vOutLive = rThrust && rThrust.bridgeInfo ? rThrust.bridgeInfo.vOut_mV : 0;

    // Live Thrust decomposition (Momentum vs Pressure terms) from engineModel.js
    const c = state.cycle;
    const fMomStr = c ? fmtInt(c.F_momentum) : '0';
    const fPresStr = c ? fmtInt(c.F_pressure) : '0';
    const fTotStr = c ? fmtInt(c.F) : '0';
    const a9Str = c ? c.A9.toFixed(5) : '0.00000';

    dom.modelTabContainer.innerHTML = `
        <section class="model-section">
            <h4>${t('modelChainTitle')} — ${getStationCode(state.activeStation)} (${getSensorLabel(ch.sensorId)})</h4>
            <div class="chain-blocks mono">
                <span class="chain-node">x_true<small>${unit}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">1st-Order Lag<small>${cfg.lagEnabled ? `τ = ${Number(cfg.tau).toFixed(2)} s` : 'OFF'}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">Hysteresis<small>${cfg.hysteresisEnabled ? `H = ${Number(cfg.hysteresis).toFixed(1)} ${unit}` : 'OFF'}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">+ b₀ + d·t<small>${cfg.driftEnabled ? `${Number(cfg.offset).toFixed(1)} + ${Number(cfg.driftRate).toFixed(2)}·t` : 'OFF'}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">+ N(0, σ²)<small>${cfg.noiseEnabled ? `σ = ${Number(cfg.sigma).toFixed(1)} ${unit}` : 'OFF'}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">Saturation<small>${state.saturationEnabled ? `[${spec.rangeMin}, ${fmtInt(spec.rangeMax)}] ${unit}` : 'OFF'}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">ADC<small>${lsbText}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node">EMA Filter<small>${emaText}</small></span><span class="chain-arrow">→</span>
                <span class="chain-node val-cyan">y_meas<small>${unit}</small></span>
            </div>
            <p class="model-flag">${t('modelOrderFlag')}</p>
        </section>

        <section class="model-section">
            <h4>${t('modelThrustTitle')}</h4>
            <div class="tp-settings mono">F = ṁ_a[(1 + f)V₉ − V₀] + (P₉ − P₀)·A₉ &nbsp;(V₀ = 0 m/s)</div>
            <div class="formula-hint" style="margin-top:5px;">
                Momentum term: ${fMomStr} N &nbsp;+&nbsp; Pressure term: ${fPresStr} N (A₉ = ${a9Str} m²) &nbsp;=&nbsp; Total Thrust F = ${fTotStr} N
            </div>
        </section>

        <section class="model-section">
            <h4>${t('modelBridgeTitle')}</h4>
            <div class="tp-settings mono">${t('modelBridgeFormula')}</div>
            <div class="formula-hint" style="margin-top:5px;">
                Live Thrust Stand: V_ex = 10.0 V, GF = 2.0, ε = ${epsMicro.toFixed(1)} µε, Mode = ${bMode.toUpperCase()} → V_out = ${vOutLive.toFixed(2)} mV
            </div>
        </section>

        <section class="model-section">
            <h4>${t('modelLimitsTitle')}</h4>
            <ul class="model-limits-list">${t('modelLimitsList')}</ul>
        </section>
    `;
}

/**
 * Task 4: Run staircase calibration + hysteresis loop on the active sensor and render plot & metrics.
 */
function runCalibrationSweepUI() {
    if (!state.cycle || !calibrationChart) return;
    const ch = state.channels[state.activeStation];
    const ctx = buildSensorContext(state.cycle);
    const res = runStaircaseCalibration(ch, ctx, DT, 11);
    state.lastCalibration = res;
    calibrationChart.render(res);

    const m = res.metrics;
    const u = res.unit;
    const resStr = m.adcBits === 'ideal' ? 'Ideal (∞)' : `${m.resolutionUnits.toFixed(3)} ${u} (${m.resolutionPctFS.toFixed(3)}%FS)`;

    if (dom.calMetricsGrid) {
        dom.calMetricsGrid.innerHTML = `
            <div class="cal-metric-tile"><span>${t('calMetSens')}</span><strong>${m.sensitivity.toFixed(4)} ${u}/${u}</strong></div>
            <div class="cal-metric-tile"><span>${t('calMetOff')}</span><strong>${m.zeroOffset >= 0 ? '+' : ''}${m.zeroOffset.toFixed(2)} ${u}</strong></div>
            <div class="cal-metric-tile"><span>${t('calMetNl')}</span><strong>${m.nonLinearityPctFS.toFixed(3)} %FS</strong></div>
            <div class="cal-metric-tile"><span>${t('calMetHyst')}</span><strong class="${m.hysteresisUnits > 1 ? 'val-orange' : 'val-green'}">${m.hysteresisUnits.toFixed(2)} ${u} (${m.hysteresisPctFS.toFixed(2)} %FS)</strong></div>
            <div class="cal-metric-tile"><span>${t('calMetRes')}</span><strong>${resStr}</strong></div>
            <div class="cal-metric-tile"><span>${t('calMetRep')}</span><strong>${m.repeatabilityPctFS.toFixed(3)} %FS</strong></div>
        `;
    }
    if (state.activeTab === 'tab-procedure') {
        refreshTestProceduresTab();
    }
}

function refreshTestProceduresTab() {
    if (!dom.testProceduresContainer) return;
    renderTestProceduresTab(dom.testProceduresContainer, state, applyTestProcedurePreset);
}

/**
 * Task 3: Apply settings for one of TP-01..TP-08 directly to existing sliders and toggles.
 */
function applyTestProcedurePreset(tp) {
    const p = tp.preset;
    state.saturationEnabled = true;
    state.testCellMode = false;
    state.emaCutoffHz = p.ema ?? 0;
    Object.assign(state.engine, DEFAULT_ENGINE_CONFIG, p.engine || {});
    if (p.station && p.sensor) {
        state.channels[p.station].loadSensor(p.sensor);
        if (p.sensorCfg) state.channels[p.station].updateConfig(p.sensorCfg);
        state.activeStation = p.station;
    }
    initializeSteadyState();
    syncEngineControlsUI();
    syncSensorControlsUI();
    if (p.openPlot) openPlotForMetric(p.openPlot);
    if (p.openTab) switchTab(p.openTab);
    if (p.openTab === 'tab-calibration') runCalibrationSweepUI();
    validationDirty = true;
    renderReadouts();
    refreshTestProceduresTab();
    showToast(`${tp.id}: ${tp.settingsText[document.documentElement.lang === 'tr' ? 'tr' : 'en']}`, 'info');
}

/**
 * Build a concise settings summary string with ISO timestamp for CSV & PNG exports (Task 7).
 */
function buildSettingsSummaryLine() {
    const e = state.engine;
    const ch = state.channels[state.activeStation];
    const cfg = ch.config;
    return [
        `UTC=${new Date().toISOString()}`,
        `h=${e.altitude}m`,
        `dT_ISA=${e.deltaT_ISA}K`,
        `Throttle=${e.throttle}%`,
        `Inlet=${e.inlet}`,
        `Comp=${e.compressor}(${e.stages}stg,IGV=${e.igvAngle}deg)`,
        `Comb=${e.combustor}`,
        `Nozz=${e.nozzle}`,
        `AB=${e.afterburner ? 'ON' : 'OFF'}`,
        `Station=${state.activeStation}`,
        `Sensor=${ch.sensorId}`,
        `tau=${cfg.tau}s`,
        `sigma=${cfg.sigma}`,
        `b0=${cfg.offset}`,
        `d=${cfg.driftRate}`,
        `H=${cfg.hysteresis}`,
        `ADC=${cfg.adcBits}`,
        `EMA=${state.emaCutoffHz}Hz`
    ].join(' | ');
}

/**
 * Task 7: Export the currently open plot canvas as a PNG with dark background and settings/timestamp footer.
 */
function exportPlotPng() {
    if (!dom.timeSeriesCanvas) return;
    const src = dom.timeSeriesCanvas;
    const out = document.createElement('canvas');
    const footerH = 34;
    out.width = src.width;
    out.height = src.height + footerH;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#090b0d';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    ctx.fillStyle = '#14171d';
    ctx.fillRect(0, src.height, out.width, footerH);
    ctx.fillStyle = '#9aa1ad';
    ctx.font = '11px Consolas, monospace';
    ctx.fillText(buildSettingsSummaryLine(), 10, src.height + 21);

    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.href = out.toDataURL('image/png');
    link.download = `aee203_plot_${state.openPlotMetric || 'signal'}_${stamp}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(t('toastPngExported'), 'ok');
}

/**
 * Build chart metadata descriptor for any of the 9 clickable sensor cards (all dual-trace: True vs Measured).
 */
function getMetricPlotMeta(metricKey) {
    const stCfg = STATION_CONFIG[metricKey];
    const ch = state.channels[metricKey];
    const spec = SENSOR_SPECS[ch.sensorId];

    const titleMap = {
        t0: 'qtyT0',
        p0: 'qtyP0',
        st3: 'qtyP3',
        st5: 'qtyT5',
        rpm: 'qtyRpm',
        thrust: 'qtyF',
        mdot: 'qtyMdot',
        dt: 'qtyDT',
        dp: 'qtyDP'
    };
    const extraMap = {
        t0: t('devNtc'),
        p0: t('devBaro'),
        rpm: t('devHall'),
        mdot: t('devVenturi'),
        dt: t('devDiffTc'),
        dp: t('devDiffPress')
    };
    const hasCeiling = spec.id === 'pt100' || spec.id === 'bourdon' || spec.id === 'strain-gauge';

    return {
        titleKey: titleMap[metricKey] || 'qtyT5',
        titleExtra: extraMap[metricKey] || getSensorLabel(ch.sensorId),
        unit: stCfg.unit,
        hasMeasured: true,
        showCeiling: state.saturationEnabled && hasCeiling,
        rangeMax: spec.rangeMax,
        isCoarseQuant: String(ch.config.adcBits) === '8'
    };
}

function updateActiveTileHighlights() {
    document.querySelectorAll('.sensor-card').forEach((btn) => {
        const key = btn.getAttribute('data-plot-metric');
        const isActive = state.openPlotMetric !== null
            ? key === state.openPlotMetric
            : key === state.activeStation;
        btn.classList.toggle('is-plot-active', isActive);
    });
}

function updateDrawerHeader(meta) {
    const baseTitle = t(meta.titleKey);
    dom.drawerPlotTitle.textContent = meta.titleExtra ? `${baseTitle} — ${meta.titleExtra}` : baseTitle;
    dom.drawerPlotBadge.textContent = meta.unit;
}

/**
 * Open the live plot drawer for the clicked metric (or seamlessly switch if already open).
 */
function openPlotForMetric(rawMetric) {
    const metricKey = rawMetric === 'active' ? state.activeStation : rawMetric;
    if (!state.history[metricKey]) return;

    // If user clicked P3 / T5 / Thrust tile, also focus that station cleanly so sensor controls match
    if ((metricKey === 'st3' || metricKey === 'st5' || metricKey === 'thrust') && state.activeStation !== metricKey) {
        state.activeStation = metricKey;
        state.stepCapture = null;
        validationDirty = true;
        syncSensorControlsUI();
    }

    state.openPlotMetric = metricKey;
    const meta = getMetricPlotMeta(metricKey);
    updateDrawerHeader(meta);
    dom.livePlotDrawer.classList.remove('is-hidden');
    updateActiveTileHighlights();

    if (charts) {
        charts.loadMetricSeries(meta, state.history[metricKey]);
        window.requestAnimationFrame(() => charts.resize());
    }
    updateLiveStatsStrip();
    if (sensorVisualizer && state.cycle) {
        sensorVisualizer.update(
            state.cycle,
            state.readings,
            state.channels,
            state.openPlotMetric,
            state.activeStation,
            0,
            state.running
        );
    }
    renderReadouts();
}

function closePlotDrawer() {
    state.openPlotMetric = null;
    dom.livePlotDrawer.classList.add('is-hidden');
    updateActiveTileHighlights();
}

function refreshOpenPlotMeta() {
    if (!state.openPlotMetric || !charts) return;
    const meta = getMetricPlotMeta(state.openPlotMetric);
    updateDrawerHeader(meta);
    charts.loadMetricSeries(meta, state.history[state.openPlotMetric]);
}

function setSegActive(groupName, value) {
    const group = document.querySelector(`[data-seg-group="${groupName}"]`);
    if (!group) return;
    group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-value') === String(value));
    });
}

function syncEngineControlsUI() {
    const e = state.engine;
    setSegActive('inlet', e.inlet);
    setSegActive('compressor', e.compressor);
    setSegActive('combustor', e.combustor);
    setSegActive('nozzle', e.nozzle);

    // Stages (active only when Axial compressor is selected)
    const isAxial = e.compressor === 'axial';
    dom.sliderStages.value = e.stages;
    dom.sliderStages.disabled = !isAxial;
    dom.valStages.textContent = isAxial ? String(e.stages) : '—';

    dom.sliderIgv.value = e.igvAngle;
    dom.valIgv.textContent = `${e.igvAngle > 0 ? '+' : ''}${e.igvAngle}°`;

    dom.chkAfterburner.checked = Boolean(e.afterburner);

    // Sync Vertical Cockpit Thrust Lever (50%..100% -> 0%..100% track height)
    const pctFrac = Math.min(1, Math.max(0, (e.throttle - 50) / 50));
    const pctCss = `${(pctFrac * 100).toFixed(1)}%`;
    dom.quadrantFill.style.height = pctCss;
    dom.quadrantHandle.style.bottom = pctCss;
    dom.quadrantTrack.setAttribute('aria-valuenow', String(e.throttle));
    dom.valThrottle.textContent = `${e.throttle}%`;
    document.querySelectorAll('.detent-btn').forEach((btn) => {
        const det = Number(btn.getAttribute('data-detent'));
        btn.classList.toggle('is-active', Math.abs(e.throttle - det) < 1);
    });

    dom.sliderAltitude.value = e.altitude;
    dom.valAltitude.textContent = `${fmtInt(e.altitude)} m`;

    dom.sliderIsaDev.value = e.deltaT_ISA;
    dom.valIsaDev.textContent = `${e.deltaT_ISA >= 0 ? '+' : ''}${e.deltaT_ISA} K`;

    const cMod = ENGINE_MODULES.compressor[e.compressor];
    const bMod = ENGINE_MODULES.combustor[e.combustor];
    const nMod = ENGINE_MODULES.nozzle[e.nozzle];
    const piMaxEff = isAxial ? (cMod.pi_c_max * (e.stages / 5)).toFixed(1) : cMod.pi_c_max.toFixed(1);
    const abTag = e.afterburner ? ' · AB:ON' : '';
    dom.moduleInfoText.textContent =
        `πc,max=${piMaxEff} · ηb=${bMod.eta_b} · ηn=${nMod.eta_n}${abTag}`;
}

function renderSensorSegButtons() {
    const stId = state.activeStation;
    const ch = state.channels[stId];

    if (stId === 'thrust') {
        dom.sensorGroupLabel.textContent = t('lblBridgeMode');
        const modes = [
            { val: 'quarter', label: t('bridgeQuarterBtn') },
            { val: 'half', label: t('bridgeHalfBtn') },
            { val: 'full', label: t('bridgeFullBtn') }
        ];
        const activeBridge = ch.config.bridgeMode || 'quarter';
        dom.sensorSegGroup.innerHTML = modes
            .map((m) => `<button type="button" class="seg-btn ${m.val === activeBridge ? 'is-active' : ''}" data-bridge="${m.val}">${m.label}</button>`)
            .join('');
        dom.sensorSegGroup.querySelectorAll('.seg-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-bridge');
                ch.updateConfig({ bridgeMode: mode });
                ch.driftTime = 0;
                renderSensorSegButtons();
                showToast(t('toastBridgeSwitch', { label: t(BRIDGE_LABEL_KEYS[mode]) }), 'info');
            });
        });
        dom.bridgeMetaRow.classList.remove('is-hidden');
    } else {
        dom.sensorGroupLabel.textContent = t('lblSensorType');
        const stCfg = STATION_CONFIG[stId];
        const btnKeys = {
            'type-k': 'sensTypeKBtn',
            pt100: 'sensPt100Btn',
            capacitive: 'sensCapBtn',
            bourdon: 'sensBourdonBtn'
        };
        dom.sensorSegGroup.innerHTML = stCfg.sensors
            .map((sId) => `<button type="button" class="seg-btn ${sId === ch.sensorId ? 'is-active' : ''}" data-sensor="${sId}">${t(btnKeys[sId])}</button>`)
            .join('');
        dom.sensorSegGroup.querySelectorAll('.seg-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextSensor = btn.getAttribute('data-sensor');
                if (ch.sensorId === nextSensor) return;
                ch.loadSensor(nextSensor);
                const xTrue = stCfg.extractTrueValue(state.cycle);
                ch.resetState(xTrue);
                state.stepCapture = null;
                state.history[stId] = [];
                syncSensorControlsUI();
                refreshOpenPlotMeta();
                renderReadouts();
            });
        });
        dom.bridgeMetaRow.classList.add('is-hidden');
    }
}

function updateAdcStepLabel() {
    const ch = state.channels[state.activeStation];
    const spec = SENSOR_SPECS[ch.sensorId];
    const adc = String(ch.config.adcBits || 'ideal');
    if (adc === 'ideal') {
        dom.adcStepReadout.textContent = t('adcContinuousFmt', {
            min: spec.rangeMin,
            max: fmtInt(spec.rangeMax),
            unit: spec.unit
        });
    } else {
        const bits = parseInt(adc, 10);
        const step = (spec.rangeMax - spec.rangeMin) / Math.pow(2, bits);
        dom.adcStepReadout.textContent = t('adcStepFmt', {
            step: step.toFixed(step >= 1 ? 2 : 3),
            unit: spec.unit,
            min: spec.rangeMin,
            max: fmtInt(spec.rangeMax)
        });
    }
}

function syncSensorControlsUI() {
    const ch = state.channels[state.activeStation];
    const spec = SENSOR_SPECS[ch.sensorId];
    const cfg = ch.config;

    setSegActive('station', state.activeStation);
    renderSensorSegButtons();
    dom.sensorSummaryText.textContent = t(SENSOR_SUMMARY_KEYS[ch.sensorId]);

    setSegActive('adc', cfg.adcBits || 'ideal');
    setSegActive('ema', String(state.emaCutoffHz));
    updateAdcStepLabel();
    dom.chkLag.checked = Boolean(cfg.lagEnabled);
    dom.chkHyst.checked = Boolean(cfg.hysteresisEnabled);
    dom.chkSat.checked = Boolean(state.saturationEnabled);
    dom.chkTestCell.checked = Boolean(state.testCellMode);

    dom.sliderTau.min = 0;
    dom.sliderTau.max = spec.limits.tauMax;
    dom.sliderTau.step = 0.05;
    dom.sliderTau.value = cfg.tau;
    dom.sliderTau.disabled = !cfg.lagEnabled;
    dom.valTau.textContent = `${Number(cfg.tau).toFixed(2)} s`;

    const sigmaDec = spec.limits.sigmaMax >= 100 ? 0 : 1;
    dom.sliderSigma.min = 0;
    dom.sliderSigma.max = spec.limits.sigmaMax;
    dom.sliderSigma.step = spec.limits.sigmaMax >= 100 ? 5 : 0.1;
    dom.sliderSigma.value = cfg.noiseEnabled ? cfg.sigma : 0;
    dom.valSigma.textContent = `${Number(dom.sliderSigma.value).toFixed(sigmaDec)} ${spec.unit}`;

    dom.sliderOffset.min = -spec.limits.offsetRange;
    dom.sliderOffset.max = spec.limits.offsetRange;
    dom.sliderOffset.step = spec.limits.offsetRange >= 100 ? 10 : 0.5;
    dom.sliderOffset.value = cfg.driftEnabled ? cfg.offset : 0;
    const offVal = Number(dom.sliderOffset.value);
    dom.valOffset.textContent = `${offVal >= 0 ? '+' : ''}${offVal.toFixed(1)} ${spec.unit}`;

    dom.sliderDrift.min = -spec.limits.driftMax;
    dom.sliderDrift.max = spec.limits.driftMax;
    dom.sliderDrift.step = spec.limits.driftMax >= 10 ? 0.5 : 0.01;
    dom.sliderDrift.value = cfg.driftEnabled ? cfg.driftRate : 0;
    const drVal = Number(dom.sliderDrift.value);
    dom.valDrift.textContent = `${drVal >= 0 ? '+' : ''}${drVal.toFixed(2)} ${spec.unit}/s`;

    dom.sliderHyst.min = 0;
    dom.sliderHyst.max = spec.limits.hysteresisMax;
    dom.sliderHyst.step = spec.limits.hysteresisMax >= 100 ? 5 : 0.5;
    dom.sliderHyst.value = cfg.hysteresis;
    dom.sliderHyst.disabled = !cfg.hysteresisEnabled;
    dom.valHyst.textContent = `${Number(cfg.hysteresis).toFixed(1)} ${spec.unit}`;

    if (svgEngine) svgEngine.setActiveStation(state.activeStation);
    updateActiveTileHighlights();
}

function updateQuickValidationCard() {
    if (!state.cycle) return;
    const steady = computeSteadyStateValidation(state.cycle);
    const maxRefErr = steady.rows.reduce((acc, r) => Math.max(acc, Math.abs(r.pctError)), 0);
    const allPass = steady.rows.every((r) => r.pass);

    dom.quickValRefBadge.textContent = allPass ? t('qvalPassFmt', { err: maxRefErr.toFixed(3) }) : t('qvalCheck');
    dom.quickValRefBadge.className = `qval-badge mono ${allPass ? 'qval-pass' : 'qval-warn'}`;
    dom.quickValRefDetail.textContent = steady.matchesLive ? t('qvalRefLiveMatch') : t('qvalRefCustom');

    if (!state.stepCapture) {
        dom.quickValStepBadge.textContent = t('qvalStepReady');
        dom.quickValStepBadge.className = 'qval-badge mono qval-pass';
        dom.quickValStepDetail.textContent = t('qvalStepReadySub');
    } else if (state.stepCapture.status === 'recording') {
        const sc = state.stepCapture;
        dom.quickValStepBadge.textContent = t('qvalStepCapturing');
        dom.quickValStepBadge.className = 'qval-badge mono qval-warn';
        dom.quickValStepDetail.textContent = t('qvalStepCapturingSub', {
            sensor: getSensorLabel(sc.sensorId),
            elapsed: sc.elapsed.toFixed(2),
            tau: sc.tau.toFixed(2),
            x0: sc.x0.toFixed(1),
            x1: sc.x1.toFixed(1),
            unit: sc.unit
        });
    } else {
        const sc = state.stepCapture;
        dom.quickValStepBadge.textContent = sc.saturatedDuringStep
            ? t('qvalStepClipped')
            : t('qvalStepDoneFmt', { pct: sc.achievedPct.toFixed(1) });
        dom.quickValStepBadge.className = `qval-badge mono ${sc.saturatedDuringStep ? 'qval-warn' : 'qval-pass'}`;
        dom.quickValStepDetail.textContent = sc.saturatedDuringStep
            ? t('qvalStepClippedSub', { sensor: getSensorLabel(sc.sensorId), pct: sc.achievedPct.toFixed(1) })
            : t('qvalStepDoneSub', {
                sensor: getSensorLabel(sc.sensorId),
                tau: sc.tau.toFixed(2),
                pct: sc.achievedPct.toFixed(2)
            });
    }
}

function renderReadouts() {
    const c = state.cycle;
    const stCfg = STATION_CONFIG[state.activeStation];
    const ch = state.channels[state.activeStation];
    const reading = state.readings[state.activeStation];
    if (!c || !reading) return;

    const dec = stCfg.decimals;

    dom.simTimeDisplay.textContent = `t = ${state.simTime.toFixed(2)} s`;
    dom.logCountDisplay.textContent = `${fmtInt(state.csvLog.length)} / ${fmtInt(MAX_CSV_ROWS)} ${t('ptsUnit')}`;
    const activeTag = `${getStationCode(state.activeStation)} · ${getSensorLabel(ch.sensorId).toUpperCase()}`;
    dom.activeChannelTag.textContent = activeTag;
    dom.diagActiveName.textContent = activeTag;

    const trueStr = dec === 0 ? fmtInt(reading.xTrue) : reading.xTrue.toFixed(dec);
    const measStr = dec === 0 ? fmtInt(reading.yMeas) : reading.yMeas.toFixed(dec);
    const absSign = reading.absError >= 0 ? '+' : '';
    const absStr = `${absSign}${dec === 0 ? fmtInt(reading.absError) : reading.absError.toFixed(dec)}`;
    const relSign = reading.relErrorPct >= 0 ? '+' : '';
    const relStr = `${relSign}${reading.relErrorPct.toFixed(2)}%`;

    dom.readoutTrue.textContent = `${trueStr} ${reading.unit}`;
    dom.readoutMeas.textContent = `${measStr} ${reading.unit}`;
    dom.readoutErr.textContent = `${absStr} ${reading.unit} (${relStr})`;
    dom.readoutErr.className = reading.isSaturated || Math.abs(reading.relErrorPct) >= 5
        ? 'val-red'
        : Math.abs(reading.relErrorPct) >= 1.5
            ? 'val-yellow'
            : '';

    if (reading.isSaturated) {
        dom.readoutStatus.textContent = t('statusSaturated');
        dom.readoutStatus.className = 'status-err';
    } else if (c.isChoked) {
        dom.readoutStatus.textContent = t('statusChoked');
        dom.readoutStatus.className = 'status-warn';
    } else if (c.M9 > 1.005) {
        dom.readoutStatus.textContent = `M9=${c.M9.toFixed(2)}`;
        dom.readoutStatus.className = 'val-cyan';
    } else {
        dom.readoutStatus.textContent = t('statusNormal');
        dom.readoutStatus.className = 'status-ok';
    }

    if (reading.bridgeInfo) {
        dom.bridgeMetaRow.textContent = t('bridgeMetaFmt', {
            mv: reading.bridgeInfo.vOut_mV.toFixed(2),
            gain: reading.bridgeInfo.gain,
            drift: `${reading.driftError >= 0 ? '+' : ''}${fmtInt(reading.driftError)}`
        });
    }

    // 9 Sensor Card live values & dynamic device labels
    const dT = c.T5 - c.T2;
    const dP_kPa = c.P5_kPa - c.P2_kPa;
    const epr = c.P2_kPa > 0 ? c.P5_kPa / c.P2_kPa : 1;

    dom.sumT0.textContent = `${c.T2.toFixed(1)} K`;
    dom.sumP0.textContent = `${c.P2_kPa.toFixed(1)} kPa`;
    dom.sumP3.textContent = `${c.P3_kPa.toFixed(1)} kPa`;
    dom.sumT5.textContent = `${c.T5.toFixed(1)} K`;
    dom.sumRpm.textContent = `${fmtInt(c.rpm)} RPM`;
    dom.sumThrust.textContent = `${fmtInt(c.F)} N`;
    dom.sumMdot.textContent = `${c.m_dot.toFixed(2)} kg/s`;
    dom.sumDT.textContent = `${dT.toFixed(1)} K`;
    dom.subDT.textContent = `${c.T2.toFixed(1)} → ${c.T5.toFixed(1)} K`;
    dom.sumDP.textContent = `${dP_kPa.toFixed(1)} kPa · EPR ${epr.toFixed(2)}`;

    updateLiveStatsStrip();

    dom.cardDevP3.textContent = getSensorLabel(state.channels.st3.sensorId);
    dom.cardDevT5.textContent = getSensorLabel(state.channels.st5.sensorId);
    const bMode = state.channels.thrust.config.bridgeMode || 'quarter';
    const bKey = bMode === 'full' ? 'bridgeFullBtn' : bMode === 'half' ? 'bridgeHalfBtn' : 'bridgeQuarterBtn';
    dom.cardDevThrust.textContent = `${getSensorLabel('strain-gauge')} (${t(bKey)})`;

    if (dom.stationTableBody) {
        dom.stationTableBody.innerHTML = `
            <tr><td>${t('rowSt0')}</td><td class="mono">${c.P0_kPa.toFixed(2)}</td><td class="mono">${c.T0.toFixed(1)}</td><td class="mono">ρ₀=${c.rho0.toFixed(4)} kg/m³</td></tr>
            <tr><td>${t('rowSt2')}</td><td class="mono">${c.P2_kPa.toFixed(2)}</td><td class="mono">${c.T2.toFixed(1)}</td><td class="mono">${t('rowSt2Detail')}</td></tr>
            <tr><td>${t('rowSt3')}</td><td class="mono">${c.P3_kPa.toFixed(2)}</td><td class="mono">${c.T3.toFixed(1)}</td><td class="mono">πc=${c.pi_c.toFixed(2)}</td></tr>
            <tr><td>${t('rowSt4')}</td><td class="mono">${c.P4_kPa.toFixed(2)}</td><td class="mono">${c.T4.toFixed(1)}</td><td class="mono">f=${c.f.toFixed(4)}</td></tr>
            <tr><td>${t('rowSt5')}</td><td class="mono">${c.P5_kPa.toFixed(2)}</td><td class="mono">${c.T5.toFixed(1)}</td><td class="mono">NPR=${c.NPR.toFixed(2)}</td></tr>
            <tr><td>${t('rowSt9')}</td><td class="mono">${c.P9_kPa.toFixed(2)}</td><td class="mono">${c.T9.toFixed(1)}</td><td class="mono">V₉=${c.V9.toFixed(1)} m/s</td></tr>
        `;
    }

    if (charts) {
        charts.updateStationProfile(c);
    }

    if (validationDirty) {
        updateQuickValidationCard();
        if (state.activeTab === 'tab-validation') {
            refreshValidationTab();
        } else {
            validationDirty = false;
        }
    }
    if (state.activeTab === 'tab-model') {
        renderModelTab();
    } else if (state.activeTab === 'tab-procedure') {
        refreshTestProceduresTab();
    }
}

function refreshValidationTab() {
    if (!dom.validationContainer || !state.cycle) return;
    renderValidationTab(dom.validationContainer, state.cycle, state.stepCapture, DT);
    validationDirty = false;
    const btnLoadRef = document.getElementById('btnLoadRefCase');
    if (btnLoadRef) {
        btnLoadRef.addEventListener('click', loadReferenceCase);
    }
}

function switchLanguage(lang) {
    setLang(lang);

    document.querySelectorAll('.lang-btn').forEach((btn) => {
        const isActive = btn.getAttribute('data-lang') === lang;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    dom.btnRunPause.textContent = state.running ? t('btnPause') : t('btnRun');
    dom.btnClosePlotDrawer.setAttribute('aria-label', t('btnClosePlot'));
    dom.btnClosePlotDrawer.setAttribute('title', t('btnClosePlot'));

    syncSensorControlsUI();

    if (svgEngine) svgEngine.updateLanguage();
    if (charts) charts.updateLanguage();
    if (calibrationChart) calibrationChart.updateLanguage();
    if (sensorVisualizer) sensorVisualizer.updateLanguage();
    if (state.openPlotMetric) {
        updateDrawerHeader(getMetricPlotMeta(state.openPlotMetric));
        if (sensorVisualizer && state.cycle) {
            sensorVisualizer.update(
                state.cycle,
                state.readings,
                state.channels,
                state.openPlotMetric,
                state.activeStation,
                0,
                state.running
            );
        }
    }

    updateQuickValidationCard();
    refreshValidationTab();
    renderModelTab();
    refreshTestProceduresTab();
    renderReadouts();
}

function simulationTick() {
    if (!state.running) return;

    state.simTime += DT;

    // Optional Realistic Test-Cell Mode: 1st-order spool inertia (tau_spool = 1.2 s) & ±0.35% micro-turbulence
    let evalInputs = state.engine;
    if (state.testCellMode) {
        const spoolAlpha = 1 - Math.exp(-DT / 1.2);
        state.spoolThrottle += spoolAlpha * (state.engine.throttle - state.spoolThrottle);
        // Smooth colored micro-turbulence (~±0.35% 1-sigma)
        state.turbFactor = 0.78 * state.turbFactor + 0.22 * (0.0035 * randomGaussian());
        evalInputs = { ...state.engine, throttle: state.spoolThrottle };
    } else {
        state.spoolThrottle = state.engine.throttle;
        state.turbFactor = 0;
    }

    const cycle = evaluateEngineCycle(evalInputs);
    if (state.testCellMode) {
        const mult = 1 + state.turbFactor;
        cycle.m_dot *= mult;
        cycle.F *= mult;
        cycle.P3 *= mult;
        cycle.P3_kPa = cycle.P3 / 1000;
        cycle.T5 *= (1 + state.turbFactor * 0.6);
        cycle.P5 *= mult;
        cycle.P5_kPa = cycle.P5 / 1000;
    }
    state.cycle = cycle;

    const ctx = buildSensorContext(cycle);
    for (const stId of Object.keys(state.channels)) {
        const xTrue = STATION_CONFIG[stId].extractTrueValue(cycle);
        state.readings[stId] = stepChannel(state.channels[stId], xTrue, ctx);
    }

    recordHistoryBuffers();

    const activeReading = state.readings[state.activeStation];

    if (state.stepCapture && state.stepCapture.status === 'recording') {
        const sc = state.stepCapture;
        sc.elapsed += DT;
        if (activeReading.isSaturated) sc.saturatedDuringStep = true;
        if (sc.elapsed >= sc.tau - 1e-6) {
            const denom = sc.x1 - sc.x0;
            sc.achievedPct = Math.abs(denom) > 1e-6
                ? ((activeReading.yMeas - sc.x0) / denom) * 100
                : 0;
            sc.status = 'done';
            validationDirty = true;
            showToast(
                t('toastStepDone', { tau: sc.tau.toFixed(2), pct: sc.achievedPct.toFixed(1) }),
                sc.saturatedDuringStep ? 'warn' : 'ok'
            );
        } else {
            validationDirty = true;
        }
    }

    // Stream live dual-trace sample (True vs Measured) to the on-demand plot drawer if open
    if (state.openPlotMetric && charts) {
        const buf = state.history[state.openPlotMetric];
        const latest = buf[buf.length - 1];
        if (latest) {
            const chOpen = state.channels[state.openPlotMetric];
            const isCoarse = chOpen && String(chOpen.config.adcBits) === '8';
            charts.pushTimeSeriesSample(latest.t, latest.y1, latest.y2, isCoarse);
        }
    }

    if (activeReading) {
        state.csvLog.push({
            time_s: state.simTime.toFixed(2),
            altitude_m: cycle.inputs.altitude.toFixed(0),
            deltaT_ISA_K: cycle.inputs.deltaT_ISA.toFixed(1),
            throttle_pct: cycle.inputs.throttle.toFixed(1),
            compressor: cycle.inputs.compressor,
            combustor: cycle.inputs.combustor,
            nozzle: cycle.inputs.nozzle,
            active_station: state.activeStation,
            active_sensor: activeReading.sensorId,
            x_true: activeReading.xTrue.toFixed(3),
            y_meas: activeReading.yMeas.toFixed(3),
            abs_error: activeReading.absError.toFixed(3),
            rel_error_pct: activeReading.relErrorPct.toFixed(3),
            saturated: activeReading.isSaturated ? 'TRUE' : 'FALSE',
            P0_kPa: cycle.P0_kPa.toFixed(3),
            T0_K: cycle.T0.toFixed(2),
            P3_kPa: cycle.P3_kPa.toFixed(2),
            T3_K: cycle.T3.toFixed(2),
            P4_kPa: cycle.P4_kPa.toFixed(2),
            T4_K: cycle.T4.toFixed(2),
            P5_kPa: cycle.P5_kPa.toFixed(2),
            T5_K: cycle.T5.toFixed(2),
            V9_m_s: cycle.V9.toFixed(2),
            m_dot_kg_s: cycle.m_dot.toFixed(3),
            thrust_N: cycle.F.toFixed(1),
            rpm: cycle.rpm.toFixed(0)
        });
        if (state.csvLog.length > MAX_CSV_ROWS) {
            state.csvLog.shift();
        }
    }

    renderReadouts();
}

function animationLoop(ts) {
    if (!lastRafTs) lastRafTs = ts;
    const frameDt = Math.min(0.05, Math.max(0.001, (ts - lastRafTs) / 1000));
    lastRafTs = ts;
    if (svgEngine && state.cycle) {
        svgEngine.update(state.cycle, frameDt, state.running);
    }
    // Only animate the 2D physical sensor visualizer when the plot drawer is open (0 CPU when closed)
    if (state.openPlotMetric && sensorVisualizer && state.cycle) {
        sensorVisualizer.update(
            state.cycle,
            state.readings,
            state.channels,
            state.openPlotMetric,
            state.activeStation,
            frameDt,
            state.running
        );
    }
    rafId = window.requestAnimationFrame(animationLoop);
}

function selectStation(stationId) {
    if (!STATION_CONFIG[stationId]) return;
    state.activeStation = stationId;
    state.stepCapture = null;
    validationDirty = true;
    syncSensorControlsUI();
    if (state.openPlotMetric === 'st5' || state.openPlotMetric === 'st3' || state.openPlotMetric === 'thrust') {
        openPlotForMetric(stationId);
    }
    renderReadouts();
}

function applyThrottleStep() {
    const prevThrottle = state.engine.throttle;
    const nextThrottle = prevThrottle < 100 ? Math.min(100, prevThrottle + 20) : 80;
    const deltaText = nextThrottle > prevThrottle ? `+${nextThrottle - prevThrottle}%` : '-20%';

    const activeCh = state.channels[state.activeStation];
    const stCfg = STATION_CONFIG[state.activeStation];
    const x0 = stCfg.extractTrueValue(state.cycle);

    state.engine.throttle = nextThrottle;
    const newCycle = evaluateEngineCycle(state.engine);
    const x1 = stCfg.extractTrueValue(newCycle);

    syncEngineControlsUI();
    validationDirty = true;

    const tau = activeCh.config.lagEnabled ? Number(activeCh.config.tau) : 0;
    if (tau > 0 && Math.abs(x1 - x0) > 1e-4) {
        state.stepCapture = {
            status: 'recording',
            sensorId: activeCh.sensorId,
            sensorName: activeCh.spec.shortName,
            unit: stCfg.unit,
            tau,
            elapsed: 0,
            x0,
            x1,
            achievedPct: 0,
            saturatedDuringStep: false
        };
    } else {
        state.stepCapture = null;
    }

    if (!state.running) setRunning(true);
    showToast(t('toastStepApplied', { delta: deltaText, prev: prevThrottle, next: nextThrottle }), 'info');
}

function setRunning(isRunning) {
    state.running = isRunning;
    dom.btnRunPause.textContent = isRunning ? t('btnPause') : t('btnRun');
    dom.btnRunPause.classList.toggle('is-paused', !isRunning);
}

function resetDefaultSetup() {
    state.simTime = 0;
    state.csvLog = [];
    state.stepCapture = null;
    state.saturationEnabled = true;
    state.emaCutoffHz = 0;
    state.testCellMode = false;
    Object.assign(state.engine, DEFAULT_ENGINE_CONFIG);
    state.channels.t0.loadSensor('ntc');
    state.channels.p0.loadSensor('barometer');
    state.channels.st5.loadSensor('type-k');
    state.channels.st3.loadSensor('capacitive');
    state.channels.rpm.loadSensor('hall-rpm');
    state.channels.thrust.loadSensor('strain-gauge');
    state.channels.mdot.loadSensor('venturi');
    state.channels.dt.loadSensor('diff-tc');
    state.channels.dp.loadSensor('diff-p');
    state.activeStation = 'st5';
    dom.selectLabPreset.value = '';

    initializeSteadyState();
    syncEngineControlsUI();
    syncSensorControlsUI();
    refreshOpenPlotMeta();
    validationDirty = true;
    renderReadouts();
    showToast(t('toastDefaultReset'), 'info');
}

function loadReferenceCase() {
    Object.assign(state.engine, DEFAULT_ENGINE_CONFIG);
    syncEngineControlsUI();
    state.stepCapture = null;
    initializeSteadyState();
    refreshOpenPlotMeta();
    validationDirty = true;
    renderReadouts();
    showToast(t('toastRefLoaded'), 'ok');
}

function loadExperimentPreset(expNumber) {
    state.saturationEnabled = true;
    if (state.viewMode !== 'experiment') setViewMode('experiment', true);
    if (expNumber === 1) {
        Object.assign(state.engine, DEFAULT_ENGINE_CONFIG);
        state.channels.st5.loadSensor('pt100');
        state.activeStation = 'st5';
        switchTab('tab-cutaway');
        initializeSteadyState();
        syncEngineControlsUI();
        syncSensorControlsUI();
        openPlotForMetric('st5');
        showToast(t('toastExp1'), 'info');
    } else if (expNumber === 2) {
        Object.assign(state.engine, DEFAULT_ENGINE_CONFIG, { throttle: 55 });
        state.channels.st3.loadSensor('bourdon');
        state.activeStation = 'st3';
        switchTab('tab-cutaway');
        initializeSteadyState();
        syncEngineControlsUI();
        syncSensorControlsUI();
        openPlotForMetric('st3');
        showToast(t('toastExp2'), 'info');
    } else if (expNumber === 3) {
        Object.assign(state.engine, DEFAULT_ENGINE_CONFIG, { deltaT_ISA: 25, throttle: 80 });
        state.channels.thrust.loadSensor('strain-gauge');
        state.channels.thrust.updateConfig({ bridgeMode: 'quarter', driftEnabled: true, noiseEnabled: true });
        state.activeStation = 'thrust';
        switchTab('tab-cutaway');
        initializeSteadyState();
        syncEngineControlsUI();
        syncSensorControlsUI();
        openPlotForMetric('thrust');
        showToast(t('toastExp3'), 'info');
    } else if (expNumber === 4) {
        Object.assign(state.engine, DEFAULT_ENGINE_CONFIG, { nozzle: 'cd', altitude: 0, throttle: 80 });
        state.activeStation = 'thrust';
        switchTab('tab-profile');
        initializeSteadyState();
        syncEngineControlsUI();
        syncSensorControlsUI();
        showToast(t('toastExp4'), 'info');
    }
    validationDirty = true;
    renderReadouts();
}

function exportCsv() {
    if (state.csvLog.length === 0) {
        showToast(t('toastNoCsv'), 'warn');
        return;
    }
    const headers = Object.keys(state.csvLog[0]);
    const lines = [
        `# AEE203 Virtual Measurement Lab Export`,
        `# ${buildSettingsSummaryLine()}`,
        headers.join(',')
    ];
    for (const row of state.csvLog) {
        lines.push(headers.map((h) => row[h]).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.href = url;
    link.download = `aee203_jet_sensor_log_${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(t('toastCsvExported', { count: fmtInt(state.csvLog.length) }), 'ok');
}

function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
        const isTarget = btn.getAttribute('data-tab') === tabId;
        btn.classList.toggle('is-active', isTarget);
        btn.setAttribute('aria-selected', String(isTarget));
    });
    document.querySelectorAll('.tab-pane').forEach((pane) => {
        pane.classList.toggle('is-active', pane.id === tabId);
    });
    if (tabId === 'tab-validation') {
        refreshValidationTab();
    } else if (tabId === 'tab-model') {
        renderModelTab();
    } else if (tabId === 'tab-calibration') {
        window.requestAnimationFrame(() => {
            runCalibrationSweepUI();
            if (calibrationChart) calibrationChart.resize();
        });
    } else if (tabId === 'tab-procedure') {
        refreshTestProceduresTab();
    }
    if (charts && tabId === 'tab-profile') {
        window.requestAnimationFrame(() => charts.resize());
    }
}

/**
 * Switch top-level workspace view ('experiment' | 'validation') and persist safely in localStorage.
 */
function setViewMode(mode, persist = true) {
    const next = mode === 'validation' ? 'validation' : 'experiment';
    state.viewMode = next;
    document.body.classList.toggle('view-experiment', next === 'experiment');
    document.body.classList.toggle('view-validation', next === 'validation');

    document.querySelectorAll('.view-btn').forEach((btn) => {
        const isActive = btn.getAttribute('data-view') === next;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    if (persist) {
        try {
            window.localStorage.setItem(VIEW_STORAGE_KEY, next);
        } catch {
            // Incognito or restricted storage — fail silently
        }
    }

    const expTabs = ['tab-cutaway', 'tab-profile'];
    const valTabs = ['tab-model', 'tab-calibration', 'tab-validation', 'tab-procedure'];
    if (next === 'experiment' && !expTabs.includes(state.activeTab)) {
        switchTab('tab-cutaway');
    } else if (next === 'validation' && !valTabs.includes(state.activeTab)) {
        switchTab('tab-validation');
    }

    window.requestAnimationFrame(() => {
        if (charts) charts.resize();
        if (calibrationChart) calibrationChart.resize();
    });
}

function loadSavedViewMode() {
    try {
        const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
        if (saved === 'validation' || saved === 'experiment') return saved;
    } catch {
        // Ignore storage access errors
    }
    return 'experiment';
}

function bindEvents() {
    // Workspace view toggle buttons (Experiment | Validation)
    document.querySelectorAll('.view-btn').forEach((btn) => {
        btn.addEventListener('click', () => setViewMode(btn.getAttribute('data-view'), true));
    });
    if (dom.btnSwitchToValHint) {
        dom.btnSwitchToValHint.addEventListener('click', () => setViewMode('validation', true));
    }

    // Language toggle buttons (EN | TR)
    document.querySelectorAll('.lang-btn').forEach((btn) => {
        btn.addEventListener('click', () => switchLanguage(btn.getAttribute('data-lang')));
    });

    // Clickable sensor cards -> open/switch live plot drawer + 2D sensor visualizer
    document.querySelectorAll('.sensor-card').forEach((card) => {
        card.addEventListener('click', () => openPlotForMetric(card.getAttribute('data-plot-metric')));
    });

    // Plot drawer Export PNG, Clear & Close (X) buttons
    dom.btnExportPng.addEventListener('click', exportPlotPng);
    dom.btnRunCalibration.addEventListener('click', runCalibrationSweepUI);
    dom.btnClearPlot.addEventListener('click', () => {
        if (state.openPlotMetric && state.history[state.openPlotMetric]) {
            state.history[state.openPlotMetric] = [];
        }
        if (charts) charts.clearTimeSeries();
    });
    dom.btnClosePlotDrawer.addEventListener('click', closePlotDrawer);

    // Action bar buttons
    dom.btnRunPause.addEventListener('click', () => setRunning(!state.running));
    dom.btnStepInput.addEventListener('click', applyThrottleStep);
    dom.btnReset.addEventListener('click', resetDefaultSetup);
    dom.btnExportCsv.addEventListener('click', exportCsv);
    dom.selectLabPreset.addEventListener('change', (e) => {
        const num = parseInt(e.target.value, 10);
        if (Number.isFinite(num)) loadExperimentPreset(num);
    });

    // Display tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    // Test Procedure load buttons inside Tab 4
    document.querySelectorAll('[data-preset-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const num = parseInt(btn.getAttribute('data-preset-exp'), 10);
            dom.selectLabPreset.value = String(num);
            loadExperimentPreset(num);
        });
    });

    // Segmented button groups: compressor, combustor, nozzle, station, adc
    const bindSeg = (groupName, handler) => {
        const group = document.querySelector(`[data-seg-group="${groupName}"]`);
        if (!group) return;
        group.querySelectorAll('.seg-btn').forEach((btn) => {
            btn.addEventListener('click', () => handler(btn.getAttribute('data-value')));
        });
    };

    const onEngineParamChange = () => {
        syncEngineControlsUI();
        validationDirty = true;
        if (!state.running) {
            state.cycle = evaluateEngineCycle(state.engine);
            renderReadouts();
        }
    };

    bindSeg('inlet',      (val) => { state.engine.inlet = val;      onEngineParamChange(); });
    bindSeg('compressor', (val) => { state.engine.compressor = val; onEngineParamChange(); });
    bindSeg('combustor',  (val) => { state.engine.combustor = val;  onEngineParamChange(); });
    bindSeg('nozzle',     (val) => { state.engine.nozzle = val;     onEngineParamChange(); });
    bindSeg('station',    (val) => selectStation(val));
    bindSeg('adc',        (val) => {
        state.channels[state.activeStation].updateConfig({ adcBits: val });
        setSegActive('adc', val);
        updateAdcStepLabel();
        refreshOpenPlotMeta();
    });
    bindSeg('ema',        (val) => {
        state.emaCutoffHz = Number(val) || 0;
        setSegActive('ema', val);
    });

    // Optional Realistic Test-Cell Mode (Spool Inertia & Micro-Turbulence)
    dom.chkTestCell.addEventListener('change', (e) => {
        state.testCellMode = e.target.checked;
        if (!state.testCellMode) {
            state.spoolThrottle = state.engine.throttle;
            state.turbFactor = 0;
        }
    });

    // Extended Module Fine-Tuning: Axial Stages, IGV/Stator Angle, Afterburner
    dom.sliderStages.addEventListener('input', (e) => {
        state.engine.stages = Number(e.target.value);
        onEngineParamChange();
    });
    dom.sliderIgv.addEventListener('input', (e) => {
        state.engine.igvAngle = Number(e.target.value);
        onEngineParamChange();
    });
    dom.chkAfterburner.addEventListener('change', (e) => {
        state.engine.afterburner = e.target.checked;
        onEngineParamChange();
    });

    // Vertical Cockpit Thrust Lever (Pointer Drag + Keyboard + Detent Clicks)
    const updateLeverFromClientY = (clientY) => {
        const rect = dom.quadrantTrack.getBoundingClientRect();
        const frac = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
        state.engine.throttle = Math.round(50 + frac * 50);
        onEngineParamChange();
    };

    dom.quadrantTrack.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dom.quadrantTrack.setPointerCapture(e.pointerId);
        updateLeverFromClientY(e.clientY);
    });
    dom.quadrantTrack.addEventListener('pointermove', (e) => {
        if (dom.quadrantTrack.hasPointerCapture(e.pointerId)) {
            updateLeverFromClientY(e.clientY);
        }
    });
    dom.quadrantTrack.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            state.engine.throttle = Math.min(100, state.engine.throttle + 1);
            onEngineParamChange();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            state.engine.throttle = Math.max(50, state.engine.throttle - 1);
            onEngineParamChange();
        }
    });

    document.querySelectorAll('.detent-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.engine.throttle = Number(btn.getAttribute('data-detent'));
            onEngineParamChange();
        });
    });

    dom.sliderAltitude.addEventListener('input', (e) => {
        state.engine.altitude = Number(e.target.value);
        onEngineParamChange();
    });
    dom.sliderIsaDev.addEventListener('input', (e) => {
        state.engine.deltaT_ISA = Number(e.target.value);
        onEngineParamChange();
    });

    // Hardware toggle switches (Lag, Hysteresis, Saturation)
    dom.chkLag.addEventListener('change', (e) => {
        state.channels[state.activeStation].updateConfig({ lagEnabled: e.target.checked });
        dom.sliderTau.disabled = !e.target.checked;
    });
    dom.chkHyst.addEventListener('change', (e) => {
        state.channels[state.activeStation].updateConfig({ hysteresisEnabled: e.target.checked });
        dom.sliderHyst.disabled = !e.target.checked;
    });
    dom.chkSat.addEventListener('change', (e) => {
        state.saturationEnabled = e.target.checked;
        refreshOpenPlotMeta();
    });

    // Bottom Card 1: Sensor Error Injection Sliders
    dom.sliderTau.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        state.channels[state.activeStation].updateConfig({ tau: v, lagEnabled: true });
        dom.chkLag.checked = true;
        dom.valTau.textContent = `${v.toFixed(2)} s`;
    });

    dom.sliderSigma.addEventListener('input', (e) => {
        const ch = state.channels[state.activeStation];
        const v = Number(e.target.value);
        ch.updateConfig({ sigma: v, noiseEnabled: v > 0 });
        const dec = ch.spec.limits.sigmaMax >= 100 ? 0 : 1;
        dom.valSigma.textContent = `${v.toFixed(dec)} ${ch.spec.unit}`;
    });

    dom.sliderOffset.addEventListener('input', (e) => {
        const ch = state.channels[state.activeStation];
        const v = Number(e.target.value);
        const driftOn = Math.abs(v) > 0 || Math.abs(Number(dom.sliderDrift.value)) > 0;
        ch.updateConfig({ offset: v, driftEnabled: driftOn });
        dom.valOffset.textContent = `${v >= 0 ? '+' : ''}${v.toFixed(1)} ${ch.spec.unit}`;
    });

    dom.sliderDrift.addEventListener('input', (e) => {
        const ch = state.channels[state.activeStation];
        const v = Number(e.target.value);
        const driftOn = Math.abs(v) > 0 || Math.abs(Number(dom.sliderOffset.value)) > 0;
        ch.updateConfig({ driftRate: v, driftEnabled: driftOn });
        if (driftOn && ch.driftTime > 20) ch.driftTime = 0;
        dom.valDrift.textContent = `${v >= 0 ? '+' : ''}${v.toFixed(2)} ${ch.spec.unit}/s`;
    });

    dom.sliderHyst.addEventListener('input', (e) => {
        const ch = state.channels[state.activeStation];
        const v = Number(e.target.value);
        ch.updateConfig({ hysteresis: v, hysteresisEnabled: v > 0 });
        dom.chkHyst.checked = v > 0;
        dom.valHyst.textContent = `${v.toFixed(1)} ${ch.spec.unit}`;
    });

    dom.btnSensorDefaults.addEventListener('click', () => {
        const ch = state.channels[state.activeStation];
        ch.loadSensor(ch.sensorId);
        const xTrue = STATION_CONFIG[state.activeStation].extractTrueValue(state.cycle);
        ch.resetState(xTrue);
        state.saturationEnabled = true;
        syncSensorControlsUI();
        refreshOpenPlotMeta();
        showToast(t('toastFactoryRestored', { sensor: getSensorLabel(ch.sensorId) }), 'info');
    });

    dom.btnQuickLoadRef.addEventListener('click', loadReferenceCase);
}

function init() {
    setLang('en');
    cacheDom();

    svgEngine = new TurbojetSVG(dom.engineSvgContainer, (stationId) => {
        selectStation(stationId);
        showToast(t('toastFocusStation', { name: getStationFullName(stationId) }), 'info');
    });

    charts = new LabCharts(dom.timeSeriesCanvas, dom.stationProfileCanvas, MAX_HISTORY);
    calibrationChart = new CalibrationChart(dom.calibrationCanvas, dom.calibrationDevCanvas);
    sensorVisualizer = new SensorVisualizer(dom.sensorVisualizerHost);

    initializeSteadyState();
    syncEngineControlsUI();
    syncSensorControlsUI();
    bindEvents();
    renderReadouts();
    updateQuickValidationCard();
    refreshValidationTab();
    renderModelTab();
    refreshTestProceduresTab();
    setViewMode(loadSavedViewMode(), false);

    simTimerId = window.setInterval(simulationTick, DT * 1000);
    rafId = window.requestAnimationFrame(animationLoop);

    window.addEventListener('beforeunload', () => {
        if (simTimerId) window.clearInterval(simTimerId);
        if (rafId) window.cancelAnimationFrame(rafId);
    });
}

document.addEventListener('DOMContentLoaded', init);
