/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/calibration.js — Automated Staircase Calibration & Hysteresis Loop Analyzer
 *
 * Sweeps a cloned SensorChannel up from rangeMin to rangeMax (~11 staircase points)
 * and back down to rangeMin, settling >= 5*tau at each point.
 *
 * Equations computed:
 *   - Ordinary Least Squares (OLS) Best-Fit Line: y_fit = m * x + b
 *   - Sensitivity:       m = d(y)/d(x)
 *   - Zero Offset:       b = y_fit(0)
 *   - Non-Linearity:     max |y_mid(x_i) - y_fit(x_i)| / FS * 100 (%FS)
 *   - Hysteresis:        max |y_desc(x_i) - y_asc(x_i)| / FS * 100 (%FS)
 *   - Resolution:        ADC LSB (sensor units & %FS)
 *   - Repeatability:     max(2 * s_rep) / FS * 100 (%FS) over 3 repeated cycles with active noise
 */

import { SensorChannel, SENSOR_SPECS } from './sensorModel.js';
import { t } from './i18n.js';

function formatEnUsTick(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value);
    return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * Run staircase calibration & hysteresis sweep on a cloned channel with the exact current config.
 *
 * @param {SensorChannel} liveChannel   Active sensor channel to clone settings from
 * @param {Object}        context       Ambient context { deltaT_ISA, rho2, P2_kPa, emaCutoffHz }
 * @param {number}        dt            Simulation step (s), default 0.05 s
 * @param {number}        numPoints     Staircase points per direction (default 11 -> 10 intervals)
 * @returns {Object} Calibration curve points & static performance metrics
 */
export function runStaircaseCalibration(liveChannel, context = {}, dt = 0.05, numPoints = 11) {
    const spec = SENSOR_SPECS[liveChannel.sensorId];
    const cfg = { ...liveChannel.config };
    const xMin = spec.rangeMin;
    const xMax = spec.rangeMax;
    const FS = Math.max(1e-6, xMax - xMin);

    // Settling steps >= 8 * tau (satisfies >= 5*tau and ensures e^-8 < 0.03% residual lag)
    const tau = cfg.lagEnabled ? Math.max(0, Number(cfg.tau) || 0) : 0;
    const settleSteps = Math.max(12, Math.ceil((8 * tau) / dt) + 2);

    // Build staircase input vector: x_0 .. x_{M-1}
    const xPoints = [];
    for (let i = 0; i < numPoints; i++) {
        xPoints.push(xMin + (i / (numPoints - 1)) * FS);
    }

    // 1. Clean static sweep (noise OFF, drift clock frozen) to isolate hysteresis, nonlinearity & ADC
    const chStatic = new SensorChannel(liveChannel.sensorId);
    chStatic.updateConfig({ ...cfg, noiseEnabled: false, driftRate: 0 });
    chStatic.resetState(xMin);

    const ascPoints = [];
    const clippedPoints = [];
    for (let i = 0; i < numPoints; i++) {
        const x = xPoints[i];
        let lastOut = null;
        for (let s = 0; s < settleSteps; s++) {
            lastOut = chStatic.step(x, dt, context);
        }
        ascPoints.push({ x, y: lastOut.yMeas, clipped: Boolean(lastOut.isSaturated) });
        if (lastOut.isSaturated) {
            clippedPoints.push({ x, y: lastOut.yMeas });
        }
    }

    const descPoints = [];
    for (let i = numPoints - 1; i >= 0; i--) {
        const x = xPoints[i];
        let lastOut = null;
        for (let s = 0; s < settleSteps; s++) {
            lastOut = chStatic.step(x, dt, context);
        }
        descPoints.push({ x, y: lastOut.yMeas, clipped: Boolean(lastOut.isSaturated) });
        if (lastOut.isSaturated && !clippedPoints.some((p) => Math.abs(p.x - x) < 1e-9)) {
            clippedPoints.push({ x, y: lastOut.yMeas });
        }
    }
    // Align descending points by increasing x index for point-by-point comparison
    const descByIdx = [...descPoints].reverse();

    // 2. Ordinary Least Squares (OLS) best-fit line on UNCLIPPED midpoint curve only
    //    (Clipped / saturated points are excluded so upper/lower rail clipping does not contaminate the fit)
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    let validCount = 0;
    const validIndices = [];
    const midY = new Array(numPoints).fill(0);
    for (let i = 0; i < numPoints; i++) {
        const isClipped = ascPoints[i].clipped || descByIdx[i].clipped;
        const ym = 0.5 * (ascPoints[i].y + descByIdx[i].y);
        midY[i] = ym;
        if (!isClipped) {
            const xm = xPoints[i];
            validIndices.push(i);
            validCount++;
            sumX += xm;
            sumY += ym;
            sumXX += xm * xm;
            sumXY += xm * ym;
        }
    }
    const denom = validCount * sumXX - sumX * sumX;
    const slope = (validCount >= 2 && Math.abs(denom) > 1e-12)
        ? (validCount * sumXY - sumX * sumY) / denom
        : 1.0;
    const intercept = validCount >= 1 ? (sumY - slope * sumX) / validCount : 0;

    const bestFitPoints = [
        { x: xMin, y: slope * xMin + intercept },
        { x: xMax, y: slope * xMax + intercept }
    ];
    const idealPoints = [
        { x: xMin, y: xMin },
        { x: xMax, y: xMax }
    ];

    // 3. Static Metrics: Non-linearity (%FS) & Hysteresis (%FS) computed strictly on UNCLIPPED points
    let maxNonLin = 0;
    let maxHyst = 0;
    for (const i of validIndices) {
        const yFit = slope * xPoints[i] + intercept;
        maxNonLin = Math.max(maxNonLin, Math.abs(midY[i] - yFit));
        maxHyst = Math.max(maxHyst, Math.abs(descByIdx[i].y - ascPoints[i].y));
    }
    const nonLinearityPctFS = (maxNonLin / FS) * 100;
    const hysteresisPctFS = (maxHyst / FS) * 100;

    // 4. Resolution (ADC LSB = FS / 2^n)
    const adcBits = String(cfg.adcBits || 'ideal');
    let resolutionUnits = 0;
    if (adcBits !== 'ideal') {
        const bits = parseInt(adcBits, 10);
        resolutionUnits = FS / Math.pow(2, bits);
    }
    const resolutionPctFS = (resolutionUnits / FS) * 100;

    // 5. Repeatability (%FS) across 3 ascending cycles with current noise enabled
    const cycles = 3;
    const repSamples = Array.from({ length: numPoints }, () => []);
    for (let c = 0; c < cycles; c++) {
        const chRep = new SensorChannel(liveChannel.sensorId);
        chRep.updateConfig({ ...cfg, driftRate: 0 });
        chRep.resetState(xMin);
        for (let i = 0; i < numPoints; i++) {
            let lastOut = null;
            for (let s = 0; s < settleSteps; s++) {
                lastOut = chRep.step(xPoints[i], dt, context);
            }
            repSamples[i].push(lastOut.yMeas);
        }
    }
    let maxRepSpread = 0;
    for (let i = 0; i < numPoints; i++) {
        const arr = repSamples[i];
        const m = arr.reduce((a, b) => a + b, 0) / arr.length;
        const variance = arr.reduce((a, b) => a + (b - m) * (b - m), 0) / Math.max(1, arr.length - 1);
        const sRep = Math.sqrt(variance);
        maxRepSpread = Math.max(maxRepSpread, 2 * sRep);
    }
    const repeatabilityPctFS = (maxRepSpread / FS) * 100;

    // Deviation curves (y_meas - x_true) vs x_true so hysteresis loop is clearly visible
    const devAscPoints = ascPoints.map((p) => ({ x: p.x, y: p.y - p.x }));
    const devDescPoints = descPoints.map((p) => ({ x: p.x, y: p.y - p.x }));
    const devClippedPoints = clippedPoints.map((p) => ({ x: p.x, y: p.y - p.x }));
    const devZeroLine = [{ x: xMin, y: 0 }, { x: xMax, y: 0 }];

    return {
        sensorId: liveChannel.sensorId,
        unit: spec.unit,
        xMin,
        xMax,
        FS,
        settleSteps,
        settleSec: settleSteps * dt,
        idealPoints,
        ascPoints,
        descPoints,
        bestFitPoints,
        clippedPoints,
        devAscPoints,
        devDescPoints,
        devClippedPoints,
        devZeroLine,
        metrics: {
            sensitivity: slope,
            zeroOffset: intercept,
            nonLinearityPctFS,
            hysteresisUnits: maxHyst,
            hysteresisPctFS,
            resolutionUnits,
            resolutionPctFS,
            repeatabilityPctFS,
            clippedCount: clippedPoints.length,
            adcBits
        }
    };
}

/**
 * Chart.js wrapper for both Calibration XY plot AND Deviation (y_meas - x_true) vs x_true loop plot.
 */
export class CalibrationChart {
    constructor(canvas, devCanvas = null) {
        this.canvas = canvas;
        this.devCanvas = devCanvas;
        this.available = typeof window !== 'undefined' && typeof window.Chart === 'function';
        this.chart = null;
        this.devChart = null;
        this.lastResult = null;
    }

    render(calResult) {
        this.lastResult = calResult;
        if (!this.available || !this.canvas) return;

        const unit = calResult.unit;
        const datasets = [
            {
                label: t('calIdealLine'),
                data: calResult.idealPoints,
                borderColor: '#6f7785',
                borderDash: [5, 5],
                borderWidth: 1.5,
                pointRadius: 0,
                showLine: true,
                fill: false
            },
            {
                label: t('calBestFitLine'),
                data: calResult.bestFitPoints,
                borderColor: '#f97316',
                borderDash: [4, 3],
                borderWidth: 1.6,
                pointRadius: 0,
                showLine: true,
                fill: false
            },
            {
                label: t('calAscBranch'),
                data: calResult.ascPoints,
                borderColor: '#facc15',
                backgroundColor: '#facc15',
                borderWidth: 2.2,
                pointRadius: 3.5,
                showLine: true,
                fill: false
            },
            {
                label: t('calDescBranch'),
                data: calResult.descPoints,
                borderColor: '#38bdf8',
                backgroundColor: '#38bdf8',
                borderWidth: 2.2,
                pointRadius: 3.5,
                showLine: true,
                fill: false
            },
            ...(calResult.clippedPoints && calResult.clippedPoints.length > 0 ? [{
                label: t('calClippedPts'),
                data: calResult.clippedPoints,
                borderColor: '#ef4444',
                backgroundColor: '#ef4444',
                pointStyle: 'triangle',
                pointRadius: 6,
                showLine: false
            }] : [])
        ];

        if (this.chart) {
            this.chart.data.datasets = datasets;
            this.chart.options.scales.x.title.text = `${t('calAxisInput')} (${unit})`;
            this.chart.options.scales.y.title.text = `${t('calAxisOutput')} (${unit})`;
            this.chart.update('none');
        } else {
            const ctx = this.canvas.getContext('2d');
            this.chart = new window.Chart(ctx, {
                type: 'scatter',
                data: { datasets },
                options: this._buildOptions(`${t('calAxisInput')} (${unit})`, `${t('calAxisOutput')} (${unit})`)
            });
        }

        // Second plot: Deviation (y_meas - x_true) vs x_true (makes hysteresis loop clearly visible)
        if (this.devCanvas) {
            const devDatasets = [
                {
                    label: t('calDevZero'),
                    data: calResult.devZeroLine,
                    borderColor: '#6f7785',
                    borderDash: [5, 5],
                    borderWidth: 1.3,
                    pointRadius: 0,
                    showLine: true,
                    fill: false
                },
                {
                    label: t('calAscBranch'),
                    data: calResult.devAscPoints,
                    borderColor: '#facc15',
                    backgroundColor: '#facc15',
                    borderWidth: 2.2,
                    pointRadius: 3.5,
                    showLine: true,
                    fill: false
                },
                {
                    label: t('calDescBranch'),
                    data: calResult.devDescPoints,
                    borderColor: '#38bdf8',
                    backgroundColor: '#38bdf8',
                    borderWidth: 2.2,
                    pointRadius: 3.5,
                    showLine: true,
                    fill: false
                },
                ...(calResult.devClippedPoints && calResult.devClippedPoints.length > 0 ? [{
                    label: t('calClippedPts'),
                    data: calResult.devClippedPoints,
                    borderColor: '#ef4444',
                    backgroundColor: '#ef4444',
                    pointStyle: 'triangle',
                    pointRadius: 6,
                    showLine: false
                }] : [])
            ];

            if (this.devChart) {
                this.devChart.data.datasets = devDatasets;
                this.devChart.options.scales.x.title.text = `${t('calAxisInput')} (${unit})`;
                this.devChart.options.scales.y.title.text = `${t('calAxisDev')} (${unit})`;
                this.devChart.update('none');
            } else {
                const devCtx = this.devCanvas.getContext('2d');
                this.devChart = new window.Chart(devCtx, {
                    type: 'scatter',
                    data: { datasets: devDatasets },
                    options: this._buildOptions(`${t('calAxisInput')} (${unit})`, `${t('calAxisDev')} (${unit})`)
                });
            }
        }
    }

    _buildOptions(xTitle, yTitle) {
        return {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'top',
                    labels: {
                        color: '#d4d8e0',
                        boxWidth: 12,
                        font: { family: 'ui-monospace, Consolas, monospace', size: 10 }
                    }
                },
                tooltip: {
                    backgroundColor: '#111317',
                    borderColor: '#2a2e36',
                    borderWidth: 1,
                    bodyFont: { family: 'ui-monospace, Consolas, monospace' },
                    callbacks: {
                        label: (item) => {
                            const x = Number(item.parsed.x).toLocaleString('en-US', { maximumFractionDigits: 2 });
                            const y = Number(item.parsed.y).toLocaleString('en-US', { maximumFractionDigits: 2 });
                            return `${item.dataset.label}: (${x}, ${y}) ${this.lastResult.unit}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    type: 'linear',
                    title: { display: true, text: xTitle, color: '#8b929e', font: { size: 10.5, weight: '600' } },
                    ticks: { color: '#8b929e', font: { family: 'ui-monospace, Consolas, monospace', size: 9.5 }, callback: formatEnUsTick },
                    grid: { color: 'rgba(255, 255, 255, 0.06)' }
                },
                y: {
                    type: 'linear',
                    title: { display: true, text: yTitle, color: '#8b929e', font: { size: 10.5, weight: '600' } },
                    ticks: { color: '#8b929e', font: { family: 'ui-monospace, Consolas, monospace', size: 9.5 }, callback: formatEnUsTick },
                    grid: { color: 'rgba(255, 255, 255, 0.06)' }
                }
            }
        };
    }

    updateLanguage() {
        if (this.lastResult) {
            this.render(this.lastResult);
        }
    }

    resize() {
        if (this.chart) this.chart.resize();
        if (this.devChart) this.devChart.resize();
    }
}
