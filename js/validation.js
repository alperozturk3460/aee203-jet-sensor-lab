/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/validation.js — Independent Analytical Hand-Calculation Reference Case & Dynamic Step-Response Check
 *
 * Reference Operating Point:
 *   Altitude h       = 0 m (Sea Level)
 *   ISA Deviation    = 0 K (ISA+0)
 *   Compressor       = Axial (pi_c_max = 12, eta_c = 0.87)
 *   Combustor        = Annular (eta_b = 0.99, dP_loss = 0.04)
 *   Nozzle           = Convergent (eta_n = 0.96, choked at Mach 1)
 *   Throttle         = 80 %
 */

import { evaluateEngineCycle } from './engineModel.js';
import { SensorChannel, SENSOR_SPECS } from './sensorModel.js';
import { runIndependentValidationSuite, computeIdealBraytonOracle } from './independentValidation.js';
import { t } from './i18n.js';

export const REFERENCE_CONFIG = Object.freeze({
    altitude: 0,
    deltaT_ISA: 0,
    compressor: 'axial',
    combustor: 'annular',
    nozzle: 'convergent',
    throttle: 80
});

/**
 * Independent analytical hand-calculation reference values for the Reference Case.
 * Students can reproduce every entry on a scientific calculator using the equations in js/engineModel.js.
 */
export const ANALYTICAL_REFERENCE_ITEMS = Object.freeze([
    {
        id: 'T0',
        label: 'Ambient Temperature (T0)',
        unit: 'K',
        handCalc: 288.15,
        decimals: 2,
        extract: (c) => c.T0,
        formula: '288.15 - 0.0065·0 + 0'
    },
    {
        id: 'P0',
        label: 'Ambient Pressure (P0)',
        unit: 'kPa',
        handCalc: 101.325,
        decimals: 3,
        extract: (c) => c.P0_kPa,
        formula: '101.325 · (1 - 0)^5.25588'
    },
    {
        id: 'rho0',
        label: 'Ambient Density (ρ0)',
        unit: 'kg/m³',
        handCalc: 1.2252,
        decimals: 4,
        extract: (c) => c.rho0,
        formula: '101325 / (287 · 288.15)'
    },
    {
        id: 'pi_c',
        label: 'Effective Comp. Ratio (πc)',
        unit: '—',
        handCalc: 8.040,
        decimals: 3,
        extract: (c) => c.pi_c,
        formula: '1 + (12 - 1) · 0.80²'
    },
    {
        id: 'P3',
        label: 'Compressor Exit Pressure (P3)',
        unit: 'kPa',
        handCalc: 814.65,
        decimals: 2,
        extract: (c) => c.P3_kPa,
        formula: '101.325 · 8.04'
    },
    {
        id: 'T3',
        label: 'Compressor Exit Temp (T3)',
        unit: 'K',
        handCalc: 557.76,
        decimals: 2,
        extract: (c) => c.T3,
        formula: 'T2 · [1 + (πc^(0.4/1.4) - 1) / 0.87]'
    },
    {
        id: 'P4',
        label: 'Combustor Exit Pressure (P4)',
        unit: 'kPa',
        handCalc: 782.07,
        decimals: 2,
        extract: (c) => c.P4_kPa,
        formula: 'P3 · (1 - 0.04)'
    },
    {
        id: 'T4',
        label: 'Turbine Inlet Temp (T4 / TIT)',
        unit: 'K',
        handCalc: 1336.48,
        decimals: 2,
        extract: (c) => c.T4,
        formula: 'T3 + (0.021 · 43e6 · 0.99) / 1148'
    },
    {
        id: 'T5',
        label: 'Exhaust Gas Temp (T5 / EGT)',
        unit: 'K',
        handCalc: 1100.45,
        decimals: 2,
        extract: (c) => c.T5,
        formula: 'T4 - 1005·(T3 - T2) / 1148'
    },
    {
        id: 'P5',
        label: 'Turbine Exit Pressure (P5)',
        unit: 'kPa',
        handCalc: 320.70,
        decimals: 2,
        extract: (c) => c.P5_kPa,
        formula: 'P4 · [1 - (1 - T5/T4)/0.89]^(1.33/0.33)'
    },
    {
        id: 'V9',
        label: 'Nozzle Exit Velocity (V9, Choked)',
        unit: 'm/s',
        handCalc: 600.47,
        decimals: 2,
        extract: (c) => c.V9,
        formula: 'a9 = √(1.33 · 287 · T5 · 2/2.33)'
    },
    {
        id: 'm_dot',
        label: 'Air Mass Flow Rate (ṁ)',
        unit: 'kg/s',
        handCalc: 20.004,
        decimals: 3,
        extract: (c) => c.m_dot,
        formula: '25.0 · (ρ0 / 1.225) · 0.80'
    },
    {
        id: 'F',
        label: 'Net Jet Thrust (F)',
        unit: 'N',
        handCalc: 15941.2,
        decimals: 1,
        extract: (c) => c.F,
        formula: 'ṁ[(1+f)V9 − V0] + (P9 − P0)A9'
    }
]);

/**
 * Check whether the current engine inputs match the exact Reference Case.
 */
export function isAtReferenceConfig(inputs) {
    return (
        Math.abs(inputs.altitude - REFERENCE_CONFIG.altitude) < 1e-6 &&
        Math.abs(inputs.deltaT_ISA - REFERENCE_CONFIG.deltaT_ISA) < 1e-6 &&
        inputs.compressor === REFERENCE_CONFIG.compressor &&
        inputs.combustor === REFERENCE_CONFIG.combustor &&
        inputs.nozzle === REFERENCE_CONFIG.nozzle &&
        Math.abs(inputs.throttle - REFERENCE_CONFIG.throttle) < 1e-6
    );
}

/**
 * Evaluate the analytical Reference Case verification table against the live engine solver.
 */
export function computeSteadyStateValidation(liveCycle) {
    const refSimCycle = evaluateEngineCycle(REFERENCE_CONFIG);
    const matchesLive = isAtReferenceConfig(liveCycle.inputs);

    const rows = ANALYTICAL_REFERENCE_ITEMS.map((item) => {
        const refModelVal = item.extract(refSimCycle);
        const liveVal = item.extract(liveCycle);
        const compareVal = matchesLive ? liveVal : refModelVal;
        const pctError = item.handCalc !== 0
            ? ((compareVal - item.handCalc) / Math.abs(item.handCalc)) * 100
            : 0;

        return {
            ...item,
            refModelVal,
            liveVal,
            pctError,
            pass: Math.abs(pctError) < 0.05
        };
    });

    return { matchesLive, rows };
}

/**
 * Run deterministic 1st-order step-response verification at dt = 0.05 s.
 * Verifies the discrete backward-Euler lag filter y[k] = y[k-1] + (dt / (tau + dt)) * (x[k] - y[k-1])
 * against the continuous-time 1st-order benchmark: y(tau) = 1 - e^(-1) = 63.212%.
 */
export function computeDynamicStepVerification(dt = 0.05) {
    const CONTINUOUS_EXACT_PCT = (1 - Math.exp(-1)) * 100; // 63.21205588%
    const testSensors = ['type-k', 'pt100', 'capacitive', 'bourdon', 'strain-gauge'];

    return testSensors.map((sensorId) => {
        const spec = SENSOR_SPECS[sensorId];
        const tau = spec.defaults.tau;
        const stepsToTau = Math.max(1, Math.round(tau / dt));
        const actualT = stepsToTau * dt;

        // Clean isolated unit-step test (disable noise, drift, hysteresis, ADC quantization)
        const ch = new SensorChannel(sensorId);
        ch.updateConfig({
            tau,
            lagEnabled: true,
            noiseEnabled: false,
            driftEnabled: false,
            hysteresisEnabled: false,
            adcBits: 'ideal'
        });

        // Start within linear range so saturation does not interfere
        const x0 = spec.rangeMin + (spec.rangeMax - spec.rangeMin) * 0.30;
        const stepSize = (spec.rangeMax - spec.rangeMin) * 0.20;
        const x1 = x0 + stepSize;
        ch.resetState(x0);

        let yAtTau = x0;
        for (let k = 1; k <= stepsToTau; k++) {
            const sample = ch.step(x1, dt);
            yAtTau = sample.yLag;
        }

        const simPct = ((yAtTau - x0) / stepSize) * 100;
        // Exact closed-form zero-order-hold exponential response: 1 - exp(-actualT / tau)
        const discreteExactPct = (1 - Math.exp(-actualT / tau)) * 100;
        const errVsContinuous = ((simPct - CONTINUOUS_EXACT_PCT) / CONTINUOUS_EXACT_PCT) * 100;
        const errVsDiscrete = Math.abs(simPct - discreteExactPct);

        return {
            sensorId,
            sensorName: spec.shortName,
            tau,
            stepsToTau,
            actualT,
            continuousTargetPct: CONTINUOUS_EXACT_PCT,
            discreteExactPct,
            simPct,
            errVsContinuous,
            errVsDiscrete,
            pass: errVsDiscrete < 1e-6
        };
    });
}

/**
 * Render the complete Validation tab HTML into the provided container element.
 */
export function renderValidationTab(container, liveCycle, liveStepCapture, dt = 0.05) {
    if (!container) return;

    const steady = computeSteadyStateValidation(liveCycle);
    const dynamicRows = computeDynamicStepVerification(dt);

    const statusBanner = steady.matchesLive
        ? `<div class="val-banner val-banner-ok">
               <span>${t('valBannerMatch')}</span>
           </div>`
        : `<div class="val-banner val-banner-warn">
               <span>${t('valBannerCustom')}</span>
               <button type="button" id="btnLoadRefCase" class="btn btn-sm btn-accent">${t('btnLoadRef')}</button>
           </div>`;

    const sensorNameMap = {
        'type-k': 'sensTypeKName',
        pt100: 'sensPt100Name',
        capacitive: 'sensCapName',
        bourdon: 'sensBourdonName',
        'strain-gauge': 'sensStrainName'
    };

    const steadyBodyHtml = steady.rows.map((r) => `
        <tr>
            <td>${t(`valParam_${r.id}`)}<div class="formula-hint">${r.formula}</div></td>
            <td class="mono">${r.unit}</td>
            <td class="mono">${r.handCalc.toFixed(r.decimals)}</td>
            <td class="mono">${r.refModelVal.toFixed(r.decimals)}</td>
            <td class="mono">${r.liveVal.toFixed(r.decimals)}</td>
            <td class="mono ${Math.abs(r.pctError) < 0.05 ? 'text-ok' : 'text-warn'}">
                ${r.pctError >= 0 ? '+' : ''}${r.pctError.toFixed(4)}%
            </td>
            <td><span class="badge ${r.pass ? 'badge-ok' : 'badge-err'}">${r.pass ? t('valPass') : t('valCheck')}</span></td>
        </tr>
    `).join('');

    const dynamicBodyHtml = dynamicRows.map((d) => `
        <tr>
            <td>${t(sensorNameMap[d.sensorId] || d.sensorName)}</td>
            <td class="mono">${d.tau.toFixed(2)} s</td>
            <td class="mono">${t('valStepsFmt', { n: d.stepsToTau, t: d.actualT.toFixed(2) })}</td>
            <td class="mono">${d.continuousTargetPct.toFixed(2)}%</td>
            <td class="mono">${d.discreteExactPct.toFixed(2)}%</td>
            <td class="mono">${d.simPct.toFixed(2)}%</td>
            <td class="mono ${Math.abs(d.errVsContinuous) < 5 ? 'text-ok' : 'text-warn'}">
                ${d.errVsContinuous >= 0 ? '+' : ''}${d.errVsContinuous.toFixed(2)}%
            </td>
            <td><span class="badge ${d.pass ? 'badge-ok' : 'badge-err'}">${d.pass ? t('valVerified') : t('valCheck')}</span></td>
        </tr>
    `).join('');

    let liveCaptureHtml = `
        <div class="live-step-box">
            ${t('valLiveIdle')}
        </div>`;

    if (liveStepCapture) {
        const capSensorName = liveStepCapture.sensorId
            ? t(sensorNameMap[liveStepCapture.sensorId] || liveStepCapture.sensorName)
            : liveStepCapture.sensorName;
        if (liveStepCapture.status === 'recording') {
            liveCaptureHtml = `
                <div class="live-step-box is-recording">
                    ${t('valLiveRec', {
                        sensor: capSensorName,
                        tau: liveStepCapture.tau.toFixed(2),
                        elapsed: liveStepCapture.elapsed.toFixed(2),
                        x0: liveStepCapture.x0.toFixed(1),
                        x1: liveStepCapture.x1.toFixed(1),
                        unit: liveStepCapture.unit
                    })}
                </div>`;
        } else if (liveStepCapture.status === 'done') {
            const err = ((liveStepCapture.achievedPct - 63.212) / 63.212) * 100;
            const satNote = liveStepCapture.saturatedDuringStep
                ? ` <span class="badge badge-err">${t('valClippedBadge')}</span>`
                : '';
            liveCaptureHtml = `
                <div class="live-step-box is-done">
                    ${t('valLiveDone', {
                        sensor: capSensorName,
                        tau: liveStepCapture.tau.toFixed(2),
                        elapsed: liveStepCapture.elapsed.toFixed(2),
                        pct: liveStepCapture.achievedPct.toFixed(2),
                        x0: liveStepCapture.x0.toFixed(1),
                        x1: liveStepCapture.x1.toFixed(1),
                        unit: liveStepCapture.unit,
                        err: `${err >= 0 ? '+' : ''}${err.toFixed(2)}`
                    })}${satNote}
                </div>`;
        }
    }

    const indRows = runIndependentValidationSuite(liveCycle, dt);
    const indBodyHtml = indRows.map((r) => {
        const dec = Math.abs(r.expected) >= 100 ? 2 : Math.abs(r.expected) >= 1 ? 3 : 4;
        const badgeClass = r.isInfo ? 'badge-info' : (r.pass ? 'badge-ok' : 'badge-err');
        const badgeText = r.isInfo ? 'INFO' : (r.pass ? t('indPass') : t('indFail'));
        const errClass = r.isInfo ? '' : (r.pass ? 'text-ok' : 'val-red');
        return `
        <tr>
            <td>${r.test}<div class="formula-hint">${r.note}</div></td>
            <td class="mono">${r.expected.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${r.unit}</td>
            <td class="mono">${r.observed.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${r.unit}</td>
            <td class="mono">${r.absErr >= 0 ? '+' : ''}${r.absErr.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ${r.unit}</td>
            <td class="mono ${errClass}">${r.relErrPct >= 0 ? '+' : ''}${r.relErrPct.toFixed(2)}%</td>
            <td class="mono">${r.tolLabel}</td>
            <td><span class="badge ${badgeClass}">${badgeText}</span></td>
        </tr>`;
    }).join('');

    container.innerHTML = `
        ${statusBanner}
        <div class="val-grid">
            <section class="val-section">
                <h4>${t('valSec1Title')}</h4>
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>${t('valThParam')}</th>
                                <th>${t('valThUnit')}</th>
                                <th>${t('valThHand')}</th>
                                <th>${t('valThRef')}</th>
                                <th>${t('valThLive')}</th>
                                <th>${t('valThErr')}</th>
                                <th>${t('valThStatus')}</th>
                            </tr>
                        </thead>
                        <tbody>${steadyBodyHtml}</tbody>
                    </table>
                </div>
            </section>

            <section class="val-section">
                <h4>${t('valSec2Title', { dt: dt.toFixed(2) })}</h4>
                <p class="val-note">${t('valSec2Note')}</p>
                ${liveCaptureHtml}
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>${t('valThSensor')}</th>
                                <th>${t('valThTau')}</th>
                                <th>${t('valThSteps')}</th>
                                <th>${t('valThCont')}</th>
                                <th>${t('valThDisc')}</th>
                                <th>${t('valThSimTau')}</th>
                                <th>${t('valThGap')}</th>
                                <th>${t('valThStatus')}</th>
                            </tr>
                        </thead>
                        <tbody>${dynamicBodyHtml}</tbody>
                    </table>
                </div>
            </section>

            <section class="val-section">
                <h4>${t('indValTitle')}</h4>
                <p class="val-note">${t('indValNote')}</p>
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>${t('indThTest')}</th>
                                <th>${t('indThExp')}</th>
                                <th>${t('indThObs')}</th>
                                <th>${t('indThAbs')}</th>
                                <th>${t('indThRel')}</th>
                                <th>${t('indThTol')}</th>
                                <th>${t('valThStatus')}</th>
                            </tr>
                        </thead>
                        <tbody>${indBodyHtml}</tbody>
                    </table>
                </div>
            </section>

            <section class="val-section">
                <h4>${t('tbTitle')}</h4>
                <div class="tb-inputs-grid mono">
                    <label>πc <input type="number" id="tbPiC" value="8" step="0.1"></label>
                    <label>T2 (K) <input type="number" id="tbT2" value="300" step="1"></label>
                    <label>T4 (K) <input type="number" id="tbT4" value="1300" step="10"></label>
                    <label>γ <input type="number" id="tbGamma" value="1.4" step="0.01"></label>
                    <label>cp (J/kg·K) <input type="number" id="tbCp" value="1005" step="1"></label>
                    <label>Exp η (%) <input type="number" id="tbExpEta" value="44.8" step="0.1"></label>
                    <label>Exp T3 (K) <input type="number" id="tbExpT3" value="543.4" step="0.1"></label>
                    <label>Exp w_net (kJ/kg) <input type="number" id="tbExpWnet" value="339.2" step="0.1"></label>
                    <button type="button" id="btnTbCompare" class="btn-xs">${t('tbCompareBtn')}</button>
                </div>
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>${t('tbThMetric')}</th>
                                <th>${t('tbThTextbook')}</th>
                                <th>${t('tbThClosedForm')}</th>
                                <th>${t('tbThErr')}</th>
                                <th>${t('tbThStatus')}</th>
                            </tr>
                        </thead>
                        <tbody id="tbResultBody"></tbody>
                    </table>
                </div>
            </section>
        </div>
    `;

    // Bind live Textbook Example comparator (closed-form ideal Brayton oracle)
    const runTbCompare = () => {
        const pi_c = Number(document.getElementById('tbPiC')?.value) || 8;
        const T2 = Number(document.getElementById('tbT2')?.value) || 300;
        const T4 = Number(document.getElementById('tbT4')?.value) || 1300;
        const gamma = Number(document.getElementById('tbGamma')?.value) || 1.4;
        const cp = Number(document.getElementById('tbCp')?.value) || 1005;
        const expEta = Number(document.getElementById('tbExpEta')?.value) || 0;
        const expT3 = Number(document.getElementById('tbExpT3')?.value) || 0;
        const expWnet = Number(document.getElementById('tbExpWnet')?.value) || 0;

        const oracle = computeIdealBraytonOracle({ pi_c, T2, T4, gamma, cp });
        const items = [
            { name: 'Ideal Thermal Efficiency η (%)', exp: expEta, calc: oracle.etaIdealPct, unit: '%' },
            { name: 'Isentropic Compressor Exit T3 (K)', exp: expT3, calc: oracle.T3_ideal, unit: 'K' },
            { name: 'Ideal Net Specific Work w_net (kJ/kg)', exp: expWnet, calc: oracle.wNet_kJ_kg, unit: 'kJ/kg' }
        ];
        const tbody = document.getElementById('tbResultBody');
        if (!tbody) return;
        tbody.innerHTML = items.map((it) => {
            const errPct = Math.abs(it.exp) > 1e-9 ? ((it.calc - it.exp) / Math.abs(it.exp)) * 100 : 0;
            const pass = Math.abs(errPct) <= 0.5;
            return `<tr>
                <td>${it.name}</td>
                <td class="mono">${it.exp.toFixed(2)} ${it.unit}</td>
                <td class="mono">${it.calc.toFixed(2)} ${it.unit}</td>
                <td class="mono ${pass ? 'text-ok' : 'val-red'}">${errPct >= 0 ? '+' : ''}${errPct.toFixed(2)}%</td>
                <td><span class="badge ${pass ? 'badge-ok' : 'badge-err'}">${pass ? t('indPass') : t('indFail')}</span></td>
            </tr>`;
        }).join('');
    };

    const btnTb = document.getElementById('btnTbCompare');
    if (btnTb) btnTb.addEventListener('click', runTbCompare);
    runTbCompare();
}
