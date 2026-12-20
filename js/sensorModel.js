/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/sensorModel.js — Static & Dynamic Sensor Transfer Functions, Error Chain & Digital EMA Filter
 *
 * Signal processing chain for each of the 9 engine sensors:
 *   x_true
 *     -> [1] Exact Exponential 1st-Order Lag:  y[k] = y[k-1] + (1 - exp(-dt / tau)) * (x_true[k] - y[k-1])
 *     -> [2] Mechanical Hysteresis:            Play/backlash deadband operator of total width H
 *     -> [3] Static Nonlinearity / Physics:    Sensor transfer curve (e.g., Venturi sqrt propagation, Hall pulse gate, Barometer mmHg)
 *     -> [4] Zero Offset & Drift:              + b0 + d * t (plus thermal bridge drift for Strain Gauge)
 *     -> [5] Gaussian Measurement Noise:       + sigma_eff * N(0, 1)  (Box-Muller transform)
 *     -> [6] Range Saturation:                 Clamp to [rangeMin, rangeMax], flag SATURATED
 *     -> [7] ADC Quantization:                 Ideal / 8-bit / 12-bit / 16-bit uniform quantizer
 *     -> [8] Digital Low-Pass EMA Filter:      alpha = 1 - exp(-dt / tau_f), tau_f = 1 / (2*pi*fc)
 *     -> y_meas
 */

export const STATION_CONFIG = Object.freeze({
    t0: {
        id: 't0',
        code: 'St. 2',
        name: 'Inlet / Ambient Temp (T2 / T0)',
        shortName: 'Inlet T2 (NTC)',
        quantityLabel: 'Inlet / Ambient Temperature (T2 / T0)',
        unit: 'K',
        decimals: 1,
        extractTrueValue: (cycle) => cycle.T2,
        sensors: ['ntc']
    },
    p0: {
        id: 'p0',
        code: 'St. 2',
        name: 'Inlet / Ambient Pressure (P2 / P0)',
        shortName: 'Inlet P2 (Baro)',
        quantityLabel: 'Inlet / Ambient Pressure (P2 / P0)',
        unit: 'kPa',
        decimals: 2,
        extractTrueValue: (cycle) => cycle.P2_kPa,
        sensors: ['barometer']
    },
    st3: {
        id: 'st3',
        code: 'St. 3',
        name: 'Station 3 — Compressor Exit Pressure (P3)',
        shortName: 'St. 3 (Pressure P3)',
        quantityLabel: 'Compressor Exit Pressure (P3)',
        unit: 'kPa',
        decimals: 1,
        extractTrueValue: (cycle) => cycle.P3_kPa,
        sensors: ['capacitive', 'bourdon']
    },
    st5: {
        id: 'st5',
        code: 'St. 5',
        name: 'Station 5 — Exhaust Gas Temp (EGT)',
        shortName: 'St. 5 (EGT / T5)',
        quantityLabel: 'Exhaust Gas Temperature (T5)',
        unit: 'K',
        decimals: 1,
        extractTrueValue: (cycle) => cycle.T5,
        sensors: ['type-k', 'pt100']
    },
    rpm: {
        id: 'rpm',
        code: 'Shaft',
        name: 'Spool Shaft Speed (RPM)',
        shortName: 'Shaft RPM (Hall)',
        quantityLabel: 'Spool Shaft Speed (N)',
        unit: 'RPM',
        decimals: 0,
        extractTrueValue: (cycle) => cycle.rpm,
        sensors: ['hall-rpm']
    },
    thrust: {
        id: 'thrust',
        code: 'Thrust',
        name: 'Thrust Stand — Engine Net Force (F)',
        shortName: 'Thrust Stand (Force F)',
        quantityLabel: 'Engine Net Thrust (F)',
        unit: 'N',
        decimals: 0,
        extractTrueValue: (cycle) => cycle.F,
        sensors: ['strain-gauge']
    },
    mdot: {
        id: 'mdot',
        code: 'Inlet',
        name: 'Air Mass Flow Rate (ṁ)',
        shortName: 'Mass Flow ṁ (Venturi)',
        quantityLabel: 'Air Mass Flow Rate (ṁ)',
        unit: 'kg/s',
        decimals: 2,
        extractTrueValue: (cycle) => cycle.m_dot,
        sensors: ['venturi']
    },
    dt: {
        id: 'dt',
        code: 'ΔT',
        name: 'Engine Temp Rise (ΔT = T5 − T2)',
        shortName: 'Temp Rise ΔT (Diff. TC)',
        quantityLabel: 'Engine Temperature Difference (ΔT = T5 − T2)',
        unit: 'K',
        decimals: 1,
        extractTrueValue: (cycle) => cycle.T5 - cycle.T2,
        sensors: ['diff-tc']
    },
    dp: {
        id: 'dp',
        code: 'ΔP / EPR',
        name: 'Engine Pressure Diff & EPR (ΔP = P5 − P2)',
        shortName: 'Pressure Diff ΔP / EPR',
        quantityLabel: 'Engine Pressure Difference (ΔP = P5 − P2)',
        unit: 'kPa',
        decimals: 1,
        extractTrueValue: (cycle) => cycle.P5_kPa - cycle.P2_kPa,
        sensors: ['diff-p']
    }
});

export const BRIDGE_MODES = Object.freeze({
    quarter: {
        id: 'quarter',
        label: 'Quarter Bridge (1 Active, G = 1×)',
        gain: 1.0,
        thermalDriftFactor: 1.0,
        noiseDivisor: 1.0
    },
    half: {
        id: 'half',
        label: 'Half Bridge (2 Active, G = 2×)',
        gain: 2.0,
        thermalDriftFactor: 0.25,
        noiseDivisor: 2.0
    },
    full: {
        id: 'full',
        label: 'Full Bridge (4 Active, G = 4×)',
        gain: 4.0,
        thermalDriftFactor: 0.05,
        noiseDivisor: 4.0
    }
});

// Venturi flowmeter geometry constants (AEE203 standard incompressible-inlet Venturi)
export const VENTURI_PARAMS = Object.freeze({
    CD: 0.98,           // Discharge coefficient (-)
    BETA: 0.60,         // Throat-to-inlet diameter ratio d2/d1 (-)
    A2: 0.095           // Throat cross-sectional area (m^2) -> ~16.4 kPa at 20 kg/s SL
});

/**
 * Factory specifications for all 11 aerospace sensors across the 9 measurement stations.
 */
export const SENSOR_SPECS = Object.freeze({
    'type-k': {
        id: 'type-k',
        stationId: 'st5',
        name: 'Type-K Thermocouple (Chromel-Alumel)',
        shortName: 'Type-K Thermocouple',
        unit: 'K',
        rangeMin: 200,
        rangeMax: 1550,
        defaults: {
            tau: 0.40,
            sigma: 4.5,
            offset: 0.0,
            driftRate: 0.08,
            hysteresis: 0.0,
            adcBits: '12',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 4.0, sigmaMax: 20.0, offsetRange: 30.0, driftMax: 1.0, hysteresisMax: 30.0 },
        nonlinearity: (x) => 0.000018 * Math.pow(x - 700, 2),
        summary: 'Fast (τ = 0.4 s), wide range (up to 1550 K), higher noise & slight Seebeck nonlinearity.'
    },
    pt100: {
        id: 'pt100',
        stationId: 'st5',
        name: 'PT100 Platinum RTD (Class A)',
        shortName: 'PT100 RTD',
        unit: 'K',
        rangeMin: 200,
        rangeMax: 1123,
        defaults: {
            tau: 1.80,
            sigma: 0.8,
            offset: 0.0,
            driftRate: 0.02,
            hysteresis: 0.0,
            adcBits: '16',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 4.0, sigmaMax: 20.0, offsetRange: 30.0, driftMax: 1.0, hysteresisMax: 30.0 },
        nonlinearity: (x) => 0.0000015 * Math.pow(x - 700, 2),
        summary: 'High linearity & low noise, but slow (τ = 1.8 s) and saturates at 1123 K (850 °C).'
    },
    capacitive: {
        id: 'capacitive',
        stationId: 'st3',
        name: 'Capacitive Digital Pressure Transducer',
        shortName: 'Capacitive Digital',
        unit: 'kPa',
        rangeMin: 0,
        rangeMax: 1500,
        defaults: {
            tau: 0.10,
            sigma: 0.6,
            offset: 0.0,
            driftRate: 0.03,
            hysteresis: 0.5,
            adcBits: '16',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: true
        },
        limits: { tauMax: 3.0, sigmaMax: 25.0, offsetRange: 40.0, driftMax: 1.5, hysteresisMax: 60.0 },
        nonlinearity: (x) => 0.000001 * Math.pow(x - 600, 2),
        summary: 'Fast (τ = 0.1 s), 16-bit resolution, minimal hysteresis (0.5 kPa), 1500 kPa ceiling.'
    },
    bourdon: {
        id: 'bourdon',
        stationId: 'st3',
        name: 'Analog Bourdon Tube Pressure Gauge',
        shortName: 'Bourdon Tube Gauge',
        unit: 'kPa',
        rangeMin: 0,
        rangeMax: 1200,
        defaults: {
            tau: 0.55,
            sigma: 2.5,
            offset: 0.0,
            driftRate: 0.06,
            hysteresis: 28.0,
            adcBits: '8',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: true
        },
        limits: { tauMax: 3.0, sigmaMax: 25.0, offsetRange: 40.0, driftMax: 1.5, hysteresisMax: 60.0 },
        nonlinearity: (x) => 0.000012 * Math.pow(x - 600, 2),
        summary: 'Visible rising/falling hysteresis (28 kPa), coarse resolution (8-bit eq.), 1200 kPa limit.'
    },
    'strain-gauge': {
        id: 'strain-gauge',
        stationId: 'thrust',
        name: 'Strain Gauge Load Cell + Wheatstone Bridge',
        shortName: 'Strain Gauge Bridge',
        unit: 'N',
        rangeMin: 0,
        rangeMax: 25000,
        defaults: {
            tau: 0.25,
            sigma: 120.0,
            offset: 0.0,
            driftRate: 8.0,
            hysteresis: 15.0,
            adcBits: '12',
            bridgeMode: 'quarter',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: true,
            hysteresisEnabled: false
        },
        limits: { tauMax: 3.0, sigmaMax: 400.0, offsetRange: 500.0, driftMax: 30.0, hysteresisMax: 400.0 },
        nonlinearity: (x) => 0.0000003 * Math.pow(x - 10000, 2),
        summary: 'Selectable Quarter/Half/Full bridge gain (1×/2×/4× SNR) and thermal drift compensation.'
    },
    ntc: {
        id: 'ntc',
        stationId: 't0',
        name: 'NTC Thermistor (Beta = 3950 K, R25 = 10 kΩ)',
        shortName: 'NTC Thermistor',
        unit: 'K',
        rangeMin: 180,
        rangeMax: 380,
        defaults: {
            tau: 0.60,
            sigma: 0.35,
            offset: 0.0,
            driftRate: 0.01,
            hysteresis: 0.0,
            adcBits: '12',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 3.0, sigmaMax: 5.0, offsetRange: 10.0, driftMax: 0.5, hysteresisMax: 5.0 },
        nonlinearity: (x) => 0.00005 * Math.pow(x - 288, 2),
        summary: 'NTC semiconductor thermistor (β = 3950 K, τ = 0.6 s), high sensitivity near ambient.'
    },
    barometer: {
        id: 'barometer',
        stationId: 'p0',
        name: 'U-Tube Mercury Barometer (±0.5 mmHg)',
        shortName: 'U-Tube Barometer',
        unit: 'kPa',
        rangeMin: 10,
        rangeMax: 120,
        defaults: {
            tau: 0.35,
            sigma: 0.08,
            offset: 0.0,
            driftRate: 0.0,
            hysteresis: 0.0,
            adcBits: 'ideal',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 3.0, sigmaMax: 3.0, offsetRange: 5.0, driftMax: 0.2, hysteresisMax: 3.0 },
        nonlinearity: () => 0,
        summary: 'Hydrostatic mercury column h = P2/(ρ_Hg·g) with ±0.5 mmHg meniscus reading resolution.'
    },
    'hall-rpm': {
        id: 'hall-rpm',
        stationId: 'rpm',
        name: 'Hall-Effect Magnetic Tachometer (Z = 60 Teeth)',
        shortName: 'Hall-Effect Sensor',
        unit: 'RPM',
        rangeMin: 0,
        rangeMax: 25000,
        defaults: {
            tau: 0.08,
            sigma: 18.0,
            offset: 0.0,
            driftRate: 0.0,
            hysteresis: 0.0,
            adcBits: 'ideal',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 2.0, sigmaMax: 200.0, offsetRange: 300.0, driftMax: 10.0, hysteresisMax: 100.0 },
        nonlinearity: () => 0,
        summary: '60-tooth gear pulse counter (f = RPM Hz) with ±1 pulse gate quantization (20 RPM @ 20 Hz).'
    },
    venturi: {
        id: 'venturi',
        stationId: 'mdot',
        name: 'Venturi Differential-Pressure Flowmeter (Cd = 0.98, β = 0.6)',
        shortName: 'Venturi Flowmeter',
        unit: 'kg/s',
        rangeMin: 0,
        rangeMax: 35,
        defaults: {
            tau: 0.15,
            sigma: 0.35, // Applied in ΔP (kPa) domain before square-root inversion!
            offset: 0.0,
            driftRate: 0.0,
            hysteresis: 0.0,
            adcBits: '12',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 2.0, sigmaMax: 2.0, offsetRange: 3.0, driftMax: 0.2, hysteresisMax: 2.0 },
        nonlinearity: () => 0,
        summary: 'Computes ΔP = ṁ²(1−β⁴)/(2ρ₂Cd²A₂²), adds ΔP lag/noise (τ = 0.15 s), then inverts via √ΔP.'
    },
    'diff-tc': {
        id: 'diff-tc',
        stationId: 'dt',
        name: 'Differential Type-K Thermocouple (T5 − T2)',
        shortName: 'Differential TC',
        unit: 'K',
        rangeMin: 0,
        rangeMax: 1600,
        defaults: {
            tau: 0.40,
            sigma: 6.4, // Two-junction RSS noise: 4.5 * sqrt(2) ≈ 6.4 K
            offset: 0.0,
            driftRate: 0.05,
            hysteresis: 0.0,
            adcBits: '12',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 4.0, sigmaMax: 25.0, offsetRange: 30.0, driftMax: 1.0, hysteresisMax: 30.0 },
        nonlinearity: (x) => 0.000012 * Math.pow(x - 600, 2),
        summary: 'Series-opposed inlet/exit junctions outputting ΔV ≈ 41 µV/K · ΔT with combined RSS noise.'
    },
    'diff-p': {
        id: 'diff-p',
        stationId: 'dp',
        name: 'Differential Pressure & EPR Transducer (P5 − P2)',
        shortName: 'Diff. Pressure / EPR',
        unit: 'kPa',
        rangeMin: 0,
        rangeMax: 600,
        defaults: {
            tau: 0.12,
            sigma: 1.8,
            offset: 0.0,
            driftRate: 0.02,
            hysteresis: 0.5,
            adcBits: '12',
            lagEnabled: true,
            noiseEnabled: true,
            driftEnabled: false,
            hysteresisEnabled: false
        },
        limits: { tauMax: 3.0, sigmaMax: 15.0, offsetRange: 25.0, driftMax: 1.0, hysteresisMax: 25.0 },
        nonlinearity: () => 0,
        summary: 'Flexible diaphragm measuring ΔP = P5 − P2 (τ = 0.12 s, 12-bit ADC) and live EPR = P5/P2.'
    }
});

/**
 * Generate a standard normal random variate N(0, 1) via Box-Muller transform.
 */
export function randomGaussian() {
    let u1 = 0;
    let u2 = 0;
    while (u1 <= 1e-12) u1 = Math.random();
    while (u2 <= 1e-12) u2 = Math.random();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Stateful sensor channel implementing the full aerospace measurement chain + optional EMA digital filter.
 */
export class SensorChannel {
    constructor(sensorId) {
        this.loadSensor(sensorId);
    }

    loadSensor(sensorId) {
        const spec = SENSOR_SPECS[sensorId];
        if (!spec) {
            throw new Error(`Unknown sensorId: ${sensorId}`);
        }
        this.spec = spec;
        this.sensorId = sensorId;
        this.config = { ...spec.defaults };
        this.resetState(null);
    }

    resetState(initialValue = null) {
        this.initialized = initialValue !== null && Number.isFinite(initialValue);
        this.yLag = this.initialized ? initialValue : 0;
        this.yHyst = this.initialized ? initialValue : 0;
        this.yFilt = this.initialized ? initialValue : 0;
        this.venturiDpLag = null;
        this.driftTime = 0;
        this.lastOutput = null;
    }

    updateConfig(partial) {
        Object.assign(this.config, partial);
    }

    /**
     * Advance the sensor measurement chain by one simulation step dt (seconds).
     *
     * @param {number} xTrue        True physical quantity at this station (SI units)
     * @param {number} dt           Simulation time step (s), e.g., 0.05 s
     * @param {Object} context      Optional context { deltaT_ISA, rho2, P2_kPa, emaCutoffHz }
     * @returns {Object} Detailed measurement sample, physical intermediates & error breakdown
     */
    step(xTrue, dt, context = {}) {
        const cfg = this.config;
        const spec = this.spec;

        if (!this.initialized) {
            this.yLag = xTrue;
            this.yHyst = xTrue;
            this.yFilt = xTrue;
            this.initialized = true;
        }

        this.driftTime += dt;

        // ---------------------------------------------------------------------
        // 1. Exact Exponential 1st-Order Dynamic Lag (Zero-Order Hold)
        //    y[k] = y[k-1] + (1 - exp(-dt / tau)) * (x_true[k] - y[k-1])
        // ---------------------------------------------------------------------
        const tau = Math.max(0, Number(cfg.tau) || 0);
        const expAlpha = (cfg.lagEnabled && tau > 0) ? (1 - Math.exp(-dt / tau)) : 1.0;

        let yRawPhys = xTrue;
        let extras = {};

        // Special physical-domain transfer: Venturi Flowmeter (ΔP lag + noise -> √ΔP inversion)
        if (spec.id === 'venturi') {
            const rho2 = Math.max(0.15, Number(context.rho2) || 1.225);
            const { CD, BETA, A2 } = VENTURI_PARAMS;
            const betaFactor = 1 - Math.pow(BETA, 4);
            // True differential pressure in kPa: ΔP = ṁ²(1 - β⁴) / (2 * ρ₂ * Cd² * A₂²)
            const dP_true_Pa = (xTrue * xTrue * betaFactor) / (2 * rho2 * CD * CD * A2 * A2);
            const dP_true_kPa = dP_true_Pa / 1000;

            if (this.venturiDpLag === null) this.venturiDpLag = dP_true_kPa;
            this.venturiDpLag = this.venturiDpLag + expAlpha * (dP_true_kPa - this.venturiDpLag);

            const sigmaDp = Math.max(0, Number(cfg.sigma) || 0);
            const dP_noisy_kPa = Math.max(
                0,
                this.venturiDpLag + (cfg.noiseEnabled && sigmaDp > 0 ? sigmaDp * randomGaussian() : 0)
            );
            // Square-root error propagation back to measured mass flow (kg/s)
            const mdotFromDp = CD * A2 * Math.sqrt((2 * rho2 * (dP_noisy_kPa * 1000)) / betaFactor);
            this.yLag = this.yLag + expAlpha * (xTrue - this.yLag);
            this.yHyst = mdotFromDp;
            yRawPhys = mdotFromDp;
            extras.dP_true_kPa = dP_true_kPa;
            extras.dP_meas_kPa = dP_noisy_kPa;
        } else {
            this.yLag = this.yLag + expAlpha * (xTrue - this.yLag);

            // 2. Mechanical Hysteresis (Play / Backlash Deadband Operator)
            const hystBand = Math.max(0, Number(cfg.hysteresis) || 0);
            if (cfg.hysteresisEnabled && hystBand > 0) {
                const halfH = hystBand / 2;
                if (this.yLag > this.yHyst + halfH) {
                    this.yHyst = this.yLag - halfH;
                } else if (this.yLag < this.yHyst - halfH) {
                    this.yHyst = this.yLag + halfH;
                }
            } else {
                this.yHyst = this.yLag;
            }

            // 3. Intrinsic Static Nonlinearity
            const nlError = typeof spec.nonlinearity === 'function' ? spec.nonlinearity(this.yHyst) : 0;
            yRawPhys = this.yHyst + nlError;
        }

        // ---------------------------------------------------------------------
        // 4. Zero Offset & Time-Dependent Drift: b0 + d * t
        // ---------------------------------------------------------------------
        let bridgeInfo = null;
        let driftFactor = 1.0;
        let noiseDivisor = 1.0;
        let ambientThermalBias = 0.0;

        if (spec.id === 'strain-gauge') {
            const bridge = BRIDGE_MODES[cfg.bridgeMode] || BRIDGE_MODES.quarter;
            driftFactor = bridge.thermalDriftFactor;
            noiseDivisor = bridge.noiseDivisor;

            const V_ex = 10.0;
            const GF = 2.0;
            const strainFS = 1000e-6;
            const strain = (Math.max(0, xTrue) / spec.rangeMax) * strainFS;
            const vOut_mV = (bridge.gain / 4) * V_ex * GF * strain * 1000;

            const dT = Number(context.deltaT_ISA) || 0;
            ambientThermalBias = dT * 12.0 * driftFactor;

            bridgeInfo = {
                mode: bridge.id,
                gain: bridge.gain,
                vOut_mV,
                thermalDriftFactor: driftFactor
            };
        }

        let yDrifted = yRawPhys;
        let driftError = 0;
        if (cfg.driftEnabled) {
            const b0 = Number(cfg.offset) || 0;
            const d = Number(cfg.driftRate) || 0;
            driftError = b0 + d * driftFactor * this.driftTime + ambientThermalBias;
            yDrifted = yRawPhys + driftError;
        }

        // ---------------------------------------------------------------------
        // 5. Gaussian Measurement Noise (skipped for venturi since noise was injected in ΔP)
        // ---------------------------------------------------------------------
        const sigma = Math.max(0, Number(cfg.sigma) || 0);
        const sigmaEff = sigma / noiseDivisor;
        const noiseSample = (spec.id !== 'venturi' && cfg.noiseEnabled && sigmaEff > 0)
            ? sigmaEff * randomGaussian()
            : 0;
        let yNoisy = yDrifted + noiseSample;

        // Physical sensor-specific quantization/intermediates
        if (spec.id === 'ntc') {
            const T_safe = Math.max(150, yNoisy);
            const R_ohm = 10000 * Math.exp(3950 * (1 / T_safe - 1 / 298.15));
            extras.ntcOhm = R_ohm;
            extras.ntcVolt = 5.0 * (10000 / (R_ohm + 10000));
        } else if (spec.id === 'barometer') {
            // Hydrostatic column h = P / (rho_Hg * g) with ±0.5 mmHg meniscus reading resolution
            const h_mmHg_raw = ((yNoisy * 1000) / (13595 * 9.80665)) * 1000;
            const h_mmHg_quant = Math.round(h_mmHg_raw / 0.5) * 0.5;
            yNoisy = ((h_mmHg_quant / 1000) * 13595 * 9.80665) / 1000;
            extras.h_mmHg = h_mmHg_quant;
        } else if (spec.id === 'hall-rpm') {
            // 60-tooth gear: f = RPM * 60 / 60 = RPM Hz; gate count N = round(f * dt) -> ±1 pulse step
            const Z = 60;
            const freqHz = Math.max(0, (yNoisy * Z) / 60);
            const pulses = Math.round(freqHz * dt);
            const fMeasHz = pulses / dt;
            yNoisy = (fMeasHz * 60) / Z;
            extras.freqHz = fMeasHz;
        } else if (spec.id === 'diff-tc') {
            extras.emfMv = Math.max(0, 0.041 * yNoisy);
        } else if (spec.id === 'diff-p') {
            const P2_kPa = Math.max(1, Number(context.P2_kPa) || 101.325);
            extras.eprMeas = (P2_kPa + yNoisy) / P2_kPa;
        }

        // ---------------------------------------------------------------------
        // 6. Range Saturation / Clipping
        // ---------------------------------------------------------------------
        const isOverRange = yNoisy > spec.rangeMax;
        const isUnderRange = yNoisy < spec.rangeMin;
        const isSaturated = isOverRange || isUnderRange;
        const yClamped = Math.min(spec.rangeMax, Math.max(spec.rangeMin, yNoisy));

        // ---------------------------------------------------------------------
        // 7. ADC Quantization / Resolution: LSB = FS / 2^n
        //    (Note: replaces previous FS / (2^n - 1) endpoint convention)
        // ---------------------------------------------------------------------
        let yQuant = yClamped;
        let qStep = 0;
        const adcSetting = String(cfg.adcBits || 'ideal');
        if (adcSetting !== 'ideal') {
            const bits = parseInt(adcSetting, 10);
            if (Number.isFinite(bits) && bits > 0) {
                const levels = Math.pow(2, bits);
                qStep = (spec.rangeMax - spec.rangeMin) / levels;
                yQuant = spec.rangeMin + Math.round((yClamped - spec.rangeMin) / qStep) * qStep;
                yQuant = Math.min(spec.rangeMax, Math.max(spec.rangeMin, yQuant));
            }
        }

        // ---------------------------------------------------------------------
        // 8. Digital Low-Pass EMA Filter (DAQ Post-Processing)
        //    tau_f = 1 / (2 * pi * fc), alpha = 1 - exp(-dt / tau_f)
        //    y_filt[k] = alpha * y_quant[k] + (1 - alpha) * y_filt[k-1]
        // ---------------------------------------------------------------------
        const fc = Number(context.emaCutoffHz) || 0;
        let yMeas = yQuant;
        if (fc > 0) {
            const tauF = 1 / (2 * Math.PI * fc);
            const alphaF = 1 - Math.exp(-dt / tauF);
            this.yFilt = alphaF * yQuant + (1 - alphaF) * this.yFilt;
            yMeas = this.yFilt;
        } else {
            this.yFilt = yQuant;
        }

        // ---------------------------------------------------------------------
        // Error Metrics
        // ---------------------------------------------------------------------
        const absError = yMeas - xTrue;
        const relErrorPct = Math.abs(xTrue) > 1e-9 ? (absError / Math.abs(xTrue)) * 100 : 0;

        this.lastOutput = {
            sensorId: spec.id,
            stationId: spec.stationId,
            unit: spec.unit,
            xTrue,
            yLag: this.yLag,
            yHyst: this.yHyst,
            yQuant,
            yMeas,
            absError,
            relErrorPct,
            isSaturated,
            isOverRange,
            isUnderRange,
            rangeMin: spec.rangeMin,
            rangeMax: spec.rangeMax,
            fullScale: spec.rangeMax - spec.rangeMin,
            qStep,
            sigmaEff,
            driftError,
            bridgeInfo,
            extras
        };

        return this.lastOutput;
    }
}
