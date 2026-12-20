/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/engineModel.js — ISA Troposphere & 1D Steady-State Single-Shaft Turbojet Brayton Cycle
 *
 * Strict SI units throughout:
 *   Pressure: Pa (and kPa convenience fields)
 *   Temperature: K
 *   Density: kg/m^3
 *   Velocity: m/s
 *   Mass flow: kg/s
 *   Thrust: N
 *   Shaft speed: RPM
 */

export const CONSTANTS = Object.freeze({
    // Cold-section air properties
    GAMMA_A: 1.4,       // Specific heat ratio of air (-)
    CP_A: 1005,         // Specific heat at constant pressure of air, J/(kg·K)
    R: 287,             // Specific gas constant of air, J/(kg·K)

    // Hot-section combustion gas properties
    GAMMA_G: 1.33,      // Specific heat ratio of exhaust gas (-)
    CP_G: 1148,         // Specific heat at constant pressure of exhaust gas, J/(kg·K)
    Q_HV: 43e6,         // Jet-A fuel lower heating value, J/kg

    // Fixed turbine isentropic efficiency
    ETA_T: 0.89,

    // ISA Sea-Level reference constants
    T_SL: 288.15,       // Standard sea-level temperature, K
    P_SL: 101325,       // Standard sea-level pressure, Pa
    RHO_SL: 1.225,      // Standard sea-level density, kg/m^3
    LAPSE_RATE: 0.0065, // Tropospheric temperature lapse rate, K/m
    ISA_EXP: 5.25588,   // g / (R * L) barometric exponent (-)

    // Nominal sea-level full-throttle air mass flow
    M_DOT_NOMINAL: 25.0 // kg/s at 100% throttle, Sea Level ISA+0
});

export const ENGINE_MODULES = Object.freeze({
    inlet: {
        pitot: {
            id: 'pitot',
            label: 'Pitot (Subsonic)',
            pRatio: 1.0,
            tRatio: 1.0,
            description: 'Simple subsonic pitot intake (ideal static recovery: P2 = P0, T2 = T0).'
        },
        spike: {
            id: 'spike',
            label: 'Supersonic Cone (Spike)',
            pRatio: 1.06,
            tRatio: 1.015,
            description: 'Conical shock-spike diffuser providing mild ram pressure recovery (+6% P2).'
        }
    },
    compressor: {
        axial: {
            id: 'axial',
            label: 'Axial (Multi-Stage)',
            pi_c_max: 12.0,
            eta_c: 0.87,
            rpmMax: 15000,
            description: 'High pressure ratio (12:1), high efficiency (87%), compact frontal area.'
        },
        centrifugal: {
            id: 'centrifugal',
            label: 'Centrifugal (Radial)',
            pi_c_max: 5.0,
            eta_c: 0.80,
            rpmMax: 22000,
            description: 'Lower pressure ratio (5:1), rugged single-stage impeller (80% efficiency).'
        }
    },
    combustor: {
        annular: {
            id: 'annular',
            label: 'Annular',
            eta_b: 0.99,
            dP_loss: 0.04,
            description: 'Continuous ring liner: highest efficiency (99%) & lowest pressure drop (4%).'
        },
        'can-annular': {
            id: 'can-annular',
            label: 'Can-Annular',
            eta_b: 0.97,
            dP_loss: 0.06,
            description: 'Individual flame tubes inside a common annular casing (97% eff., 6% loss).'
        },
        can: {
            id: 'can',
            label: 'Can (Tubular)',
            eta_b: 0.95,
            dP_loss: 0.08,
            description: 'Separate cylindrical cans: easiest maintenance, highest pressure drop (8%).'
        }
    },
    nozzle: {
        convergent: {
            id: 'convergent',
            label: 'Convergent',
            eta_n: 0.96,
            description: 'Simple tapering exhaust; exit velocity chokes at local Mach 1 (a9).'
        },
        cd: {
            id: 'cd',
            label: 'Convergent-Divergent (C-D)',
            eta_n: 0.98,
            description: 'Full supersonic expansion down to ambient P0 (98% efficiency).'
        }
    }
});

/**
 * Clamp a numeric value to [min, max].
 */
function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
}

/**
 * Compute ISA Troposphere ambient conditions (Station 0).
 * Valid for h in [0, 11000] m and deltaT_ISA in [-20, +30] K.
 *
 * Equations:
 *   T0   = (288.15 - 0.0065 * h) + deltaT_ISA
 *   P0   = 101325 * (1 - 0.0065 * h / 288.15)^5.25588
 *   rho0 = P0 / (R * T0)
 */
export function computeISA(altitude_m, deltaT_ISA_K) {
    const h = clamp(altitude_m, 0, 11000);
    const dT = clamp(deltaT_ISA_K, -20, 30);

    const T0_std = CONSTANTS.T_SL - CONSTANTS.LAPSE_RATE * h;
    const T0 = T0_std + dT;
    const P0 = CONSTANTS.P_SL * Math.pow(1 - (CONSTANTS.LAPSE_RATE * h) / CONSTANTS.T_SL, CONSTANTS.ISA_EXP);
    const rho0 = P0 / (CONSTANTS.R * T0);

    return { h, deltaT_ISA: dT, T0, P0, rho0 };
}

/**
 * Evaluate the complete 1D steady-state single-shaft turbojet Brayton cycle.
 *
 * @param {Object} params
 * @param {number} params.altitude      Altitude h in [0, 11000] m
 * @param {number} params.deltaT_ISA    ISA temperature deviation in [-20, +30] K
 * @param {string} params.compressor    'axial' | 'centrifugal'
 * @param {string} params.combustor     'annular' | 'can-annular' | 'can'
 * @param {string} params.nozzle        'convergent' | 'cd'
 * @param {number} params.throttle      Throttle setting in [50, 100] %
 * @returns {Object} Complete thermodynamic state across stations 0, 2, 3, 4, 5, 9 and performance metrics
 */
export function evaluateEngineCycle(params) {
    const {
        altitude = 0,
        deltaT_ISA = 0,
        inlet = 'pitot',
        compressor = 'axial',
        stages = 5,
        igvAngle = 0,
        combustor = 'annular',
        nozzle = 'convergent',
        afterburner = false,
        throttle = 80
    } = params;

    const inletMod = ENGINE_MODULES.inlet[inlet] || ENGINE_MODULES.inlet.pitot;
    const compMod = ENGINE_MODULES.compressor[compressor] || ENGINE_MODULES.compressor.axial;
    const combMod = ENGINE_MODULES.combustor[combustor] || ENGINE_MODULES.combustor.annular;
    const nozzMod = ENGINE_MODULES.nozzle[nozzle] || ENGINE_MODULES.nozzle.convergent;

    const throttlePct = clamp(throttle, 50, 100);
    const u = throttlePct / 100; // Normalized throttle [0.5, 1.0]
    const stageCount = Math.round(clamp(stages, 3, 9));
    const igvDeg = clamp(igvAngle, -10, 10);
    const abActive = Boolean(afterburner);

    // -------------------------------------------------------------------------
    // Station 0: Ambient Atmosphere (ISA Troposphere)
    // -------------------------------------------------------------------------
    const isa = computeISA(altitude, deltaT_ISA);
    const { T0, P0, rho0 } = isa;

    // -------------------------------------------------------------------------
    // Station 2: Compressor Face
    //   Pitot (Reference): P2 = P0, T2 = T0
    //   Supersonic Cone:   conical shock-spike pressure recovery (P2 = 1.06*P0, T2 = 1.015*T0)
    // -------------------------------------------------------------------------
    const P2 = P0 * inletMod.pRatio;
    const T2 = T0 * inletMod.tRatio;

    // -------------------------------------------------------------------------
    // Station 2 -> 3: Compressor
    //   Axial stage scaling: pi_c_max scales linearly around 5-stage nominal (12.0 at 5 stages)
    //   IGV / Stator incidence angle: slight efficiency penalty away from 0° design point
    //   pi_c = 1 + (pi_c_max_eff - 1) * (throttle / 100)^2
    //   P3   = P2 * pi_c
    //   T3   = T2 * (1 + (1 / eta_c_eff) * (pi_c^((gamma_a - 1) / gamma_a) - 1))
    // -------------------------------------------------------------------------
    const pi_c_max_eff = compMod.id === 'axial'
        ? compMod.pi_c_max * (stageCount / 5)
        : compMod.pi_c_max;
    const eta_c_eff = Math.max(0.65, compMod.eta_c - 0.0003 * (igvDeg * igvDeg));
    const pi_c = 1 + (pi_c_max_eff - 1) * (u * u);
    const P3 = P2 * pi_c;
    const compExp = (CONSTANTS.GAMMA_A - 1) / CONSTANTS.GAMMA_A;
    const T3 = T2 * (1 + (1 / eta_c_eff) * (Math.pow(pi_c, compExp) - 1));

    // -------------------------------------------------------------------------
    // Station 3 -> 4: Combustor
    //   f  = 0.015 + 0.010 * (throttle - 50) / 50
    //   P4 = P3 * (1 - dP_loss)
    //   T4 = T3 + (f * Q_HV * eta_b) / cp_g
    // -------------------------------------------------------------------------
    const f = 0.015 + 0.010 * ((throttlePct - 50) / 50);
    const P4 = P3 * (1 - combMod.dP_loss);
    const T4 = T3 + (f * CONSTANTS.Q_HV * combMod.eta_b) / CONSTANTS.CP_G;

    // -------------------------------------------------------------------------
    // Station 4 -> 5: Turbine (Shaft Power Balance: W_turbine = W_compressor)
    //   T5 = T4 - (cp_a * (T3 - T2)) / cp_g
    //   P5 = P4 * (1 - (1 / eta_t) * (1 - T5 / T4))^(gamma_g / (gamma_g - 1))
    // -------------------------------------------------------------------------
    const T5_turb = T4 - (CONSTANTS.CP_A * (T3 - T2)) / CONSTANTS.CP_G;
    const turbBase = Math.max(1e-6, 1 - (1 / CONSTANTS.ETA_T) * (1 - T5_turb / T4));
    const turbExp = CONSTANTS.GAMMA_G / (CONSTANTS.GAMMA_G - 1);
    const P5_turb = P4 * Math.pow(turbBase, turbExp);

    // -------------------------------------------------------------------------
    // Optional Afterburner (Reheat) at Station 5 -> Nozzle Entry
    //   OFF (Reference): T5 = T5_turb, P5 = P5_turb, T_nozz = T5_turb, P_nozz = P5_turb
    //   ON: Adds +550 K reheat to nozzle entry (and +180 K exhaust thermal load at St. 5
    //       so PT100 saturation can be triggered effortlessly), with 4% flameholder pressure loss.
    // -------------------------------------------------------------------------
    const T5 = abActive ? T5_turb + 180 : T5_turb;
    const P5 = P5_turb;
    const T_nozz = abActive ? T5_turb + 550 : T5_turb;
    const P_nozz = abActive ? P5_turb * 0.96 : P5_turb;
    const f_ab = abActive ? 0.018 : 0;

    // -------------------------------------------------------------------------
    // Station 5 -> 9: Exhaust Nozzle
    //   V9_full = sqrt(max(0, 2 * cp_g * T_nozz * eta_n * (1 - (P0 / P_nozz)^((gamma_g - 1) / gamma_g))))
    // -------------------------------------------------------------------------
    const nozzExp = (CONSTANTS.GAMMA_G - 1) / CONSTANTS.GAMMA_G;
    const prRatio = P_nozz > 0 ? Math.min(1, P0 / P_nozz) : 1;
    const V9_full = Math.sqrt(
        Math.max(0, 2 * CONSTANTS.CP_G * T_nozz * nozzMod.eta_n * (1 - Math.pow(prRatio, nozzExp)))
    );

    const T9_sonic = T_nozz * (2 / (CONSTANTS.GAMMA_G + 1));
    const a9_sonic = Math.sqrt(CONSTANTS.GAMMA_G * CONSTANTS.R * T9_sonic);
    const PR_crit = Math.pow(
        1 - (1 / nozzMod.eta_n) * ((CONSTANTS.GAMMA_G - 1) / (CONSTANTS.GAMMA_G + 1)),
        -turbExp
    );

    let V9 = V9_full;
    let T9 = Math.max(50, T_nozz - (V9 * V9) / (2 * CONSTANTS.CP_G));
    let a9 = Math.sqrt(CONSTANTS.GAMMA_G * CONSTANTS.R * T9);
    let P9 = P0;
    let isChoked = false;

    if (nozzMod.id === 'convergent' && V9_full > a9_sonic) {
        isChoked = true;
        V9 = a9_sonic;
        T9 = T9_sonic;
        a9 = a9_sonic;
        P9 = P_nozz / PR_crit;
    }

    const M9 = a9 > 0 ? V9 / a9 : 0;
    const nozzleRegime = isChoked
        ? 'CHOKED (M9 = 1.00)'
        : M9 > 1.005
            ? `SUPERSONIC (M9 = ${M9.toFixed(2)})`
            : `SUBSONIC (M9 = ${M9.toFixed(2)})`;

    // -------------------------------------------------------------------------
    // Mass Flow (scaled by IGV angle ±15% at ±10°), Full Jet Thrust, Shaft Speed, TSFC
    //   m_dot      = 25.0 * (rho0 / 1.225) * (throttle / 100) * (1 + 0.015 * igvAngle)
    //   f_total    = f + f_ab
    //   rho9       = P9 / (R * T9)
    //   A9         = m_dot * (1 + f_total) / (rho9 * V9)
    //   F_momentum = m_dot * ((1 + f_total) * V9 - V0)   [V0 = 0 m/s static test stand]
    //   F_pressure = (P9 - P0) * A9                      [>0 when convergent nozzle is choked]
    //   F          = F_momentum + F_pressure
    // -------------------------------------------------------------------------
    const igvMassFactor = 1 + 0.015 * igvDeg;
    const m_dot = CONSTANTS.M_DOT_NOMINAL * (rho0 / CONSTANTS.RHO_SL) * u * igvMassFactor;
    const f_total = f + f_ab;
    const V0 = 0.0; // Static test stand
    const rho9 = (P9 > 0 && T9 > 0) ? P9 / (CONSTANTS.R * T9) : rho0;
    const A9 = (rho9 > 0 && V9 > 1e-6) ? (m_dot * (1 + f_total)) / (rho9 * V9) : 0;
    const F_momentum = m_dot * ((1 + f_total) * V9 - V0);
    const F_pressure = (P9 - P0) * A9;
    const F = F_momentum + F_pressure;
    const rpm = compMod.rpmMax * u;
    const m_dot_f = f_total * m_dot;
    const tsfc_mg_Ns = F > 0 ? (m_dot_f / F) * 1e6 : 0;

    return {
        inputs: {
            altitude: isa.h,
            deltaT_ISA: isa.deltaT_ISA,
            inlet: inletMod.id,
            compressor: compMod.id,
            stages: stageCount,
            igvAngle: igvDeg,
            combustor: combMod.id,
            nozzle: nozzMod.id,
            afterburner: abActive,
            throttle: throttlePct
        },
        // Station pressures (Pa) and temperatures (K)
        T0, P0, rho0,
        T2, P2,
        T3, P3,
        T4, P4,
        T5, P5,
        T9, P9,
        // Convenience pressures in kPa
        P0_kPa: P0 / 1000,
        P2_kPa: P2 / 1000,
        P3_kPa: P3 / 1000,
        P4_kPa: P4 / 1000,
        P5_kPa: P5 / 1000,
        P9_kPa: P9 / 1000,
        // Cycle intermediates & outputs
        pi_c,
        eta_c_eff,
        f,
        f_total,
        V0,
        V9,
        V9_full,
        a9,
        M9,
        rho9,
        A9,
        NPR: P0 > 0 ? P_nozz / P0 : 1,
        PR_crit,
        isChoked,
        nozzleRegime,
        m_dot,
        m_dot_f,
        F_momentum,
        F_pressure,
        F,
        rpm,
        tsfc_mg_Ns,
        modules: {
            inlet: inletMod,
            compressor: compMod,
            combustor: combMod,
            nozzle: nozzMod
        }
    };
}
