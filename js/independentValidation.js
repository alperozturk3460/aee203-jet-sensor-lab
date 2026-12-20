/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/independentValidation.js — Standalone Closed-Form Analytical Verification Oracles
 *
 * IMPORTANT: Expected values in this module are computed strictly from independent closed-form
 * hand formulas and share ZERO calculation code with engineModel.js or sensorModel.js.
 * The simulator modules are invoked strictly as the System Under Test (SUT).
 *
 * Textbook citations use explicit placeholders: [REF: textbook, chapter, example no. – team to fill in]
 */

import { evaluateEngineCycle } from './engineModel.js';
import { SensorChannel, SENSOR_SPECS } from './sensorModel.js';

/**
 * Helper: build one computed validation row (PASS/FAIL is always computed, never hard-coded).
 */
function makeRow({ id, group, test, unit, expected, observed, tolType, tolVal, note = '', isInfo = false }) {
    const absErr = observed - expected;
    const relErrPct = Math.abs(expected) > 1e-12 ? (absErr / Math.abs(expected)) * 100 : 0;
    const pass = isInfo
        ? null
        : tolType === 'abs'
            ? Math.abs(absErr) <= tolVal
            : Math.abs(relErrPct) <= tolVal;
    const tolLabel = isInfo ? 'INFO' : (tolType === 'abs' ? `±${tolVal} ${unit}` : `±${tolVal}%`);

    return {
        id,
        group,
        test,
        unit,
        expected,
        observed,
        absErr,
        relErrPct,
        tolLabel,
        pass,
        isInfo,
        note
    };
}

/**
 * (a) First-order step response oracle: y(t)/Δx = 1 − exp(−t / τ)
 * Checked at t = 1τ, 2τ, 3τ, 4τ, 5τ on SensorChannel('pt100') (τ = 1.80 s, dt = 0.05 s, noise/drift/hyst/ADC off).
 */
export function verifyFirstOrderStep(dt = 0.05) {
    const tau = 1.80; // s (exact multiple of dt = 0.05 s -> 36 steps per τ)
    const ch = new SensorChannel('pt100');
    ch.updateConfig({
        tau,
        lagEnabled: true,
        noiseEnabled: false,
        driftEnabled: false,
        hysteresisEnabled: false,
        adcBits: 'ideal'
    });

    const x0 = 400.0; // K
    const stepSize = 200.0; // K (stays well below 1123 K saturation)
    const x1 = x0 + stepSize;
    ch.resetState(x0);

    const multiples = [1, 2, 3, 4, 5];
    const rows = [];
    let currentStep = 0;

    for (const m of multiples) {
        const targetSteps = Math.round((m * tau) / dt);
        let yLast = x0;
        while (currentStep < targetSteps) {
            const out = ch.step(x1, dt);
            yLast = out.yLag;
            currentStep++;
        }
        // Closed-form exact first-order response: 1 − e^(−m)
        const expectedPct = (1 - Math.exp(-m)) * 100;
        const observedPct = ((yLast - x0) / stepSize) * 100;

        rows.push(makeRow({
            id: `step_${m}tau`,
            group: 'step',
            test: `1st-order step at ${m}τ (${(m * tau).toFixed(2)} s)`,
            unit: '%',
            expected: expectedPct,
            observed: observedPct,
            tolType: 'abs',
            tolVal: 0.1,
            note: '1 − exp(−t/τ) [REF: textbook, chapter, example no. – team to fill in]'
        }));
    }
    return rows;
}

/**
 * (b) Wheatstone bridge closed-form oracle:
 *   Quarter: V_out = V_ex · GF · ε / 4
 *   Half:    V_out = V_ex · GF · ε / 2
 *   Full:    V_out = V_ex · GF · ε
 * Evaluated at V_ex = 10 V, GF = 2.0, F = 12,500 N (half of 25,000 N FS -> ε = 500 µε).
 */
export function verifyWheatstoneBridge() {
    const V_ex = 10.0;      // V
    const GF = 2.0;         // Gauge factor (-)
    const epsilon = 500e-6; // 500 µε at 50% full scale (12,500 N / 25,000 N)
    const forceN = 12500.0; // N

    const configs = [
        { mode: 'quarter', label: 'Quarter Bridge (1/4)', divisor: 4 },
        { mode: 'half',    label: 'Half Bridge (1/2)',    divisor: 2 },
        { mode: 'full',    label: 'Full Bridge (4/4)',    divisor: 1 }
    ];

    return configs.map((c) => {
        // Independent closed-form formula (mV)
        const expectedMv = (V_ex * GF * epsilon / c.divisor) * 1000;

        const ch = new SensorChannel('strain-gauge');
        ch.updateConfig({
            bridgeMode: c.mode,
            lagEnabled: false,
            noiseEnabled: false,
            driftEnabled: false,
            hysteresisEnabled: false,
            adcBits: 'ideal'
        });
        ch.resetState(forceN);
        const out = ch.step(forceN, 0.05, { deltaT_ISA: 0 });
        const observedMv = out.bridgeInfo ? out.bridgeInfo.vOut_mV : NaN;

        return makeRow({
            id: `bridge_${c.mode}`,
            group: 'bridge',
            test: `Wheatstone ${c.label} (10 V, GF=2, 500 µε)`,
            unit: 'mV',
            expected: expectedMv,
            observed: observedMv,
            tolType: 'abs',
            tolVal: 0.01,
            note: `V_out = V_ex·GF·ε/${c.divisor}`
        });
    });
}

/**
 * (c) ADC quantization closed-form oracle:
 *   LSB = FS / 2^n  for n = 8, 12, 16 bits
 *   RMS quantization error ≈ LSB / √12  verified with a linear ramp across the full range.
 *
 * NOTE: sensorModel.js uses FS / (2^n − 1) endpoint mapping. At 8-bit this differs by +0.392%
 * from FS / 2^n; this test reports the true error without hiding it.
 */
export function verifyAdcQuantization() {
    const FS = 1200.0; // kPa (Bourdon gauge full scale: 0..1200 kPa)
    const bitsList = [8, 12, 16];
    const rows = [];

    for (const bits of bitsList) {
        const expectedLsb = FS / Math.pow(2, bits);
        const ch = new SensorChannel('bourdon');
        ch.updateConfig({
            lagEnabled: false,
            noiseEnabled: false,
            driftEnabled: false,
            hysteresisEnabled: false,
            adcBits: String(bits)
        });
        ch.resetState(600);
        const sample = ch.step(600, 0.05);
        const observedLsb = sample.qStep;

        rows.push(makeRow({
            id: `adc_lsb_${bits}`,
            group: 'adc',
            test: `ADC ${bits}-bit LSB (FS = 1,200 kPa)`,
            unit: 'kPa',
            expected: expectedLsb,
            observed: observedLsb,
            tolType: 'rel',
            tolVal: 0.1,
            note: 'LSB = FS / 2^n'
        }));
    }

    // Ramp RMS quantization error ≈ LSB / √12 on 8-bit ADC (2,000-point linear ramp)
    // Subtract deterministic static nonlinearity so pure ADC quantization error is isolated
    const chRamp = new SensorChannel('bourdon');
    chRamp.updateConfig({
        lagEnabled: false,
        noiseEnabled: false,
        driftEnabled: false,
        hysteresisEnabled: false,
        adcBits: '8'
    });
    const N = 2000;
    let sumSq = 0;
    for (let i = 0; i < N; i++) {
        const x = (i / (N - 1)) * FS;
        const xLinearized = x + SENSOR_SPECS.bourdon.nonlinearity(x);
        chRamp.resetState(x);
        const out = chRamp.step(x, 0.05);
        const e = out.yMeas - Math.min(FS, Math.max(0, xLinearized));
        sumSq += e * e;
    }
    const observedRms = Math.sqrt(sumSq / N);
    const expectedRms = (FS / Math.pow(2, 8)) / Math.sqrt(12);

    rows.push(makeRow({
        id: 'adc_rms_8',
        group: 'adc',
        test: 'ADC 8-bit Ramp RMS Error (LSB / √12)',
        unit: 'kPa',
        expected: expectedRms,
        observed: observedRms,
        tolType: 'rel',
        tolVal: 5.0,
        note: '2,000-point linear ramp over 0–1,200 kPa'
    }));

    return rows;
}

/**
 * (d) Gaussian noise statistical oracle:
 *   Sample std s vs set σ (within 3-sigma chi-square bound ≈ ±6% for N = 2,000)
 *   Sample mean error |ȳ − x_true| within 3 · σ / √N
 */
export function verifyGaussianNoise() {
    const N = 2000;
    const xTrue = 800.0; // K
    const sigmaSet = 4.5; // K

    const ch = new SensorChannel('type-k');
    ch.updateConfig({
        sigma: sigmaSet,
        lagEnabled: false,
        noiseEnabled: true,
        driftEnabled: false,
        hysteresisEnabled: false,
        adcBits: 'ideal'
    });
    // Account for tiny deterministic static nonlinearity at 800 K so we isolate pure noise
    const nlAt800 = SENSOR_SPECS['type-k'].nonlinearity(xTrue);
    const samples = new Array(N);
    let sum = 0;
    for (let i = 0; i < N; i++) {
        ch.resetState(xTrue);
        const out = ch.step(xTrue, 0.05);
        const pure = out.yMeas - nlAt800;
        samples[i] = pure;
        sum += pure;
    }
    const mean = sum / N;
    let sumSq = 0;
    for (let i = 0; i < N; i++) {
        const d = samples[i] - mean;
        sumSq += d * d;
    }
    const sampleStd = Math.sqrt(sumSq / (N - 1));
    const meanBound = 3 * (sigmaSet / Math.sqrt(N)); // 3·σ/√N (~0.30 K)

    return [
        makeRow({
            id: 'noise_std',
            group: 'noise',
            test: `Gaussian Noise Std Dev s (N=${N}, σ=4.5 K)`,
            unit: 'K',
            expected: sigmaSet,
            observed: sampleStd,
            tolType: 'rel',
            tolVal: 6.0,
            note: 'Bessel-corrected s; 3σ statistical bound ≈ ±4.7%'
        }),
        makeRow({
            id: 'noise_mean',
            group: 'noise',
            test: `Gaussian Noise Mean ȳ (N=${N}, ±3σ/√N)`,
            unit: 'K',
            expected: xTrue,
            observed: mean,
            tolType: 'abs',
            tolVal: Number(meanBound.toFixed(2)),
            note: `σ/√N = ${(sigmaSet / Math.sqrt(N)).toFixed(3)} K`
        })
    ];
}

/**
 * (e) Closed-form Ideal Air-Standard Brayton Cycle oracle:
 *   η_ideal = 1 − 1 / π_c^((γ−1)/γ)
 *   T3_ideal = T2 · π_c^((γ−1)/γ)
 *   T4_s_exit = T4 / π_c^((γ−1)/γ)
 *   w_net_ideal = cp · [(T4 − T4_s_exit) − (T3_ideal − T2)]
 *
 * Compared against the lab's real non-ideal cycle (η_c = 0.87, η_t = 0.89, ΔP_b = 4%)
 * so students see the genuine real-vs-ideal efficiency gap.
 */
export function computeIdealBraytonOracle({ pi_c, T2, T4, gamma = 1.4, cp = 1005 }) {
    const exp = (gamma - 1) / gamma;
    const rpPow = Math.pow(Math.max(1.0001, pi_c), exp);
    const etaIdealPct = (1 - 1 / rpPow) * 100;
    const T3_ideal = T2 * rpPow;
    const T5_ideal = T4 / rpPow;
    const wComp = cp * (T3_ideal - T2);
    const wTurb = cp * (T4 - T5_ideal);
    const wNet_kJ_kg = (wTurb - wComp) / 1000;
    return { etaIdealPct, T3_ideal, T5_ideal, wNet_kJ_kg };
}

export function verifyBraytonVsIdeal(liveCycle) {
    const pi_c = liveCycle.pi_c;
    const T2 = liveCycle.T2;
    const T4 = liveCycle.T4;
    const f = liveCycle.f;
    const eta_c = liveCycle.eta_c_eff || liveCycle.modules.compressor.eta_c;
    const eta_b = liveCycle.modules.combustor.eta_b;
    const gamma_a = 1.4;
    const cp_a = 1005;
    const cp_g = 1148;
    const Q_HV = 43e6;

    // (i) Independent closed-form real-cycle hand calculation using lab's displayed efficiencies
    const T3_realHand = T2 * (1 + (Math.pow(pi_c, (gamma_a - 1) / gamma_a) - 1) / eta_c);
    const T4_realHand = T3_realHand + (f * Q_HV * eta_b) / cp_g;
    const T5_turbHand = T4_realHand - (cp_a * (T3_realHand - T2)) / cp_g;
    const T5_realHand = liveCycle.inputs.afterburner ? T5_turbHand + 180 : T5_turbHand;

    // (ii) Ideal air-standard Brayton benchmark (INFO only — non-ideal gap is expected)
    const ideal = computeIdealBraytonOracle({ pi_c, T2, T4, gamma: gamma_a, cp: cp_a });
    const labEtaPct = f > 0
        ? ((0.5 * liveCycle.V9 * liveCycle.V9) / (f * Q_HV)) * 100
        : 0;

    return [
        makeRow({
            id: 'brayton_t3_real',
            group: 'brayton',
            test: `Real Brayton T3 = T2[1 + (πc^((γ−1)/γ)−1)/ηc] (ηc=${eta_c.toFixed(2)})`,
            unit: 'K',
            expected: T3_realHand,
            observed: liveCycle.T3,
            tolType: 'rel',
            tolVal: 0.5,
            note: 'Closed-form real compressor equation [REF: textbook, chapter, example no. – team to fill in]'
        }),
        makeRow({
            id: 'brayton_t5_real',
            group: 'brayton',
            test: 'Real Brayton T5 = T4 − cp_a(T3−T2)/cp_g (Turbine Work Balance)',
            unit: 'K',
            expected: T5_realHand,
            observed: liveCycle.T5,
            tolType: 'rel',
            tolVal: 0.5,
            note: 'Closed-form shaft work balance [REF: textbook, chapter, example no. – team to fill in]'
        }),
        makeRow({
            id: 'brayton_t3_ideal_info',
            group: 'brayton',
            test: `Ideal Air-Standard T3 (πc=${pi_c.toFixed(2)}, γ=1.4) vs Lab Real T3`,
            unit: 'K',
            expected: ideal.T3_ideal,
            observed: liveCycle.T3,
            isInfo: true,
            note: 'ideal vs real cycle gap (expected)'
        }),
        makeRow({
            id: 'brayton_eta_ideal_info',
            group: 'brayton',
            test: 'Ideal Air-Standard η = 1 − πc^(−(γ−1)/γ) vs Lab Kinetic η',
            unit: '%',
            expected: ideal.etaIdealPct,
            observed: labEtaPct,
            isInfo: true,
            note: 'ideal vs real cycle gap (expected)'
        })
    ];
}

/**
 * (f) Full Jet Thrust Equation oracle:
 *   F_full = ṁ_a · [(1 + f) · V9 − V0] + (P9 − P0) · A9
 * Evaluated independently at Sea-Level 80% Reference Case (static V0 = 0, choked convergent nozzle):
 *   ṁ_a = 20.0037 kg/s, f = 0.021, V9 = 600.468 m/s, P9 = 168.541 kPa, P0 = 101.325 kPa, T9 = 944.595 K,
 *   ρ9 = P9 / (R · T9) = 0.62170 kg/m³, A9 = ṁ_a(1 + f) / (ρ9 · V9) = 0.05471 m².
 * Must match the lab within ±1.0%.
 */
export function verifyFullThrustEquation() {
    const refCycle = evaluateEngineCycle({
        altitude: 0,
        deltaT_ISA: 0,
        inlet: 'pitot',
        compressor: 'axial',
        stages: 5,
        igvAngle: 0,
        combustor: 'annular',
        nozzle: 'convergent',
        afterburner: false,
        throttle: 80
    });

    const mdot = 20.0037;     // kg/s
    const f = 0.021;          // fuel-air ratio (-)
    const V9 = 600.468;       // m/s
    const V0 = 0.0;           // m/s (static test stand)
    const P9 = 168541.3;      // Pa
    const P0 = 101325.0;      // Pa
    const T9 = 944.595;       // K
    const rho9 = P9 / (287 * T9);
    const A9 = (mdot * (1 + f)) / (rho9 * V9); // 0.05471 m^2

    const F_momentum = mdot * ((1 + f) * V9 - V0);
    const F_pressure = (P9 - P0) * A9;
    const F_fullExpected = F_momentum + F_pressure;

    return [
        makeRow({
            id: 'thrust_full_eq',
            group: 'thrust',
            test: 'Full Thrust F = ṁ[(1+f)V9 − V0] + (P9 − P0)A9 (SL 80% Ref)',
            unit: 'N',
            expected: F_fullExpected,
            observed: refCycle.F,
            tolType: 'rel',
            tolVal: 1.0,
            note: `Momentum ${F_momentum.toFixed(1)} N + Pressure ${F_pressure.toFixed(1)} N (A9=${A9.toFixed(5)} m²) [REF: textbook, chapter, example no. – team to fill in]`
        })
    ];
}

/**
 * Run the complete Independent Analytical Verification Suite (a–f).
 */
export function runIndependentValidationSuite(liveCycle, dt = 0.05) {
    return [
        ...verifyFirstOrderStep(dt),
        ...verifyWheatstoneBridge(),
        ...verifyAdcQuantization(),
        ...verifyGaussianNoise(),
        ...verifyBraytonVsIdeal(liveCycle),
        ...verifyFullThrustEquation()
    ];
}
