/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/sensorVisualizer.js — Live 2D Physical Transducer Principle Animations
 *
 * Displays "How It Measures" below the active metric plot drawer for:
 *   - type-k       : Chromel-Alumel hot junction glow + cold ref + live Seebeck voltmeter (mV)
 *   - pt100        : Protective sheath + Pt100 coil + thermal lag waves + R(T) (Ω) + >1123 K saturation alert
 *   - bourdon      : Uncoiling C-tube + sector gear + analog dial needle showing hysteresis vs true pressure
 *   - capacitive   : Flexing diaphragm + shrinking gap d + live capacitance C = εA/d (pF)
 *   - strain-gauge : Flexing cantilever load beam + diamond Wheatstone bridge (1/4, 1/2, Full) + V_out (mV)
 *   - rpm          : Spinning 12-tooth tone wheel + Hall probe + live scrolling square wave + frequency (Hz)
 *   - mdot         : Venturi throat streamlines + live U-tube manometer ΔP level difference (kPa)
 */

import { SENSOR_SPECS } from './sensorModel.js';
import { t, getLang } from './i18n.js';

const SUITABILITY_NOTES = Object.freeze({
    'type-k': {
        en: { good: 'High-temp EGT (up to 1550 K) & fast transients (f_c = 0.40 Hz).', bad: 'Sub-kelvin precision measurements (σ = 4.5 K noise).' },
        tr: { good: 'Yüksek EGT (1550 K) ve hızlı geçişler (f_c = 0.40 Hz).', bad: '1 K altı hassas ölçümler (σ = 4.5 K gürültü).' }
    },
    pt100: {
        en: { good: 'Low-noise, high-linearity steady temps below 1123 K (σ = 0.8 K).', bad: 'Full-power EGT (>1123 K saturation) or fast transients (f_c = 0.088 Hz).' },
        tr: { good: '1123 K altında düşük gürültülü kararlı ölçümler (σ = 0.8 K).', bad: 'Tam gaz EGT (>1123 K doyum) veya hızlı geçişler (f_c = 0.088 Hz).' }
    },
    capacitive: {
        en: { good: 'Fast FADEC pressure tracking (f_c = 1.59 Hz), 16-bit precision, minimal hysteresis.', bad: 'Unpowered mechanical backup indicator.' },
        tr: { good: 'Hızlı FADEC basınç takibi (f_c = 1.59 Hz), 16-bit hassasiyet, düşük histerezis.', bad: 'Elektriksiz mekanik yedek gösterge.' }
    },
    bourdon: {
        en: { good: 'Unpowered cockpit backup dial for static ground checks (<1200 kPa).', bad: 'Closed-loop surge control (28 kPa hysteresis, 8-bit coarse steps).' },
        tr: { good: 'Statik yer kontrolleri için elektriksiz yedek kadran (<1200 kPa).', bad: 'Kapalı çevrim kontrol (28 kPa histerezis, kaba 8-bit adım).' }
    },
    'strain-gauge': {
        en: { good: 'Full-bridge thrust test cells across ambient ΔT swings (4× SNR, 95% drift rejection).', bad: 'Uncompensated Quarter Bridge in thermally varying environments or >25 kN thrust (afterburner).' },
        tr: { good: 'Tam köprü ile sıcaklık değişimli itki testleri (4× SNR, %95 kayma bastırma).', bad: 'Çeyrek köprü ile sıcak ortamlar veya >25 kN itki (art yakıcı doyumu).' }
    },
    ntc: {
        en: { good: 'High sensitivity near ambient/inlet temps (180–380 K, σ = 0.35 K).', bad: 'Hot compressor/turbine sections (>380 K) or high-speed transients.' },
        tr: { good: 'Ortam/giriş sıcaklıklarında yüksek duyarlılık (180–380 K, σ = 0.35 K).', bad: 'Sıcak kompresör/türbin bölgeleri (>380 K) veya hızlı geçişler.' }
    },
    barometer: {
        en: { good: 'Primary absolute ambient pressure reference (10–120 kPa).', bad: 'Dynamic pressure fluctuations (±0.5 mmHg meniscus resolution, slow).' },
        tr: { good: 'Mutlak ortam basıncı referansı (10–120 kPa).', bad: 'Dinamik basınç salınımları (±0.5 mmHg okuma adımı, yavaş).' }
    },
    rpm: {
        en: { good: 'Contactless shaft speed over 0–25,000 RPM (f_c = 1.99 Hz, Z = 60 teeth).', bad: 'Sub-20 RPM instantaneous resolution at 20 Hz gate window.' },
        tr: { good: '0–25,000 RPM temassız devir ölçümü (f_c = 1.99 Hz, Z = 60 diş).', bad: '20 Hz kapı süresinde 20 RPM altı anlık çözünürlük.' }
    },
    mdot: {
        en: { good: 'Low-pressure-loss inlet mass flow metering (0–35 kg/s, f_c = 1.06 Hz).', bad: 'Very low flow rates where √ΔP amplifies pressure noise.' },
        tr: { good: 'Düşük kayıplı giriş hava debisi ölçümü (0–35 kg/s, f_c = 1.06 Hz).', bad: '√ΔP karekökünün basınç gürültüsünü büyüttüğü çok düşük debiler.' }
    },
    'diff-tc': {
        en: { good: 'Direct engine ΔT = T5 − T2 measurement without external cold junction.', bad: 'Sub-kelvin precision (two-junction RSS noise σ = 6.4 K).' },
        tr: { good: 'Harici soğuk kavşaksız doğrudan ΔT = T5 − T2 ölçümü.', bad: '1 K altı hassasiyet (iki kavşak birleşik gürültü σ = 6.4 K).' }
    },
    'diff-p': {
        en: { good: 'Direct ΔP = P5 − P2 and cockpit EPR thrust indexing (f_c = 1.33 Hz).', bad: 'Static absolute pressure measurement without P2 reference.' },
        tr: { good: 'Doğrudan ΔP = P5 − P2 ve kokpit EPR itki göstergesi (f_c = 1.33 Hz).', bad: 'P2 referansı olmadan mutlak basınç ölçümü.' }
    }
});

function fmtEn(num, decimals = 2) {
    return Number(num).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

/**
 * Generate an SVG path for a 12-tooth ferromagnetic tone wheel centered at (cx, cy).
 */
function buildGearPath(cx, cy, rInner, rOuter, teeth = 12) {
    let d = '';
    const step = (Math.PI * 2) / teeth;
    for (let i = 0; i < teeth; i++) {
        const a0 = i * step;
        const a1 = a0 + step * 0.22;
        const a2 = a0 + step * 0.34;
        const a3 = a0 + step * 0.66;
        const a4 = a0 + step * 0.78;
        const pts = [
            [cx + rInner * Math.cos(a0), cy + rInner * Math.sin(a0)],
            [cx + rInner * Math.cos(a1), cy + rInner * Math.sin(a1)],
            [cx + rOuter * Math.cos(a2), cy + rOuter * Math.sin(a2)],
            [cx + rOuter * Math.cos(a3), cy + rOuter * Math.sin(a3)],
            [cx + rInner * Math.cos(a4), cy + rInner * Math.sin(a4)]
        ];
        d += (i === 0 ? 'M' : 'L') + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L') + ' ';
    }
    return d + 'Z';
}

export class SensorVisualizer {
    constructor(container) {
        this.container = container;
        this.currentMode = null;
        this.phase = 0;
        this.gearAngleDeg = 0;
        this.pulseHistory = new Array(52).fill(0);
        this.venturiParticles = [0.05, 0.22, 0.38, 0.54, 0.70, 0.86];
        this.els = {};

        this._buildShell();
    }

    _buildShell() {
        this.container.innerHTML = `
            <div class="vis-header">
                <span id="visSectionLabel" class="vis-kicker mono">${t('visSectionLabel')}</span>
                <span id="visDeviceTitle" class="vis-device-title"></span>
            </div>
            <div class="vis-body">
                <div id="visSvgHost" class="vis-svg-host"></div>
                <div class="vis-info-col">
                    <div class="vis-metric-box">
                        <span id="visMetricLabel" class="vis-metric-label"></span>
                        <span id="visMetricValue" class="vis-metric-val mono">—</span>
                    </div>
                    <p id="visDescText" class="vis-desc"></p>
                    <div id="visSuitBox" class="vis-suit-box"></div>
                </div>
            </div>
        `;

        this.els = {
            sectionLabel: this.container.querySelector('#visSectionLabel'),
            deviceTitle: this.container.querySelector('#visDeviceTitle'),
            svgHost: this.container.querySelector('#visSvgHost'),
            metricLabel: this.container.querySelector('#visMetricLabel'),
            metricValue: this.container.querySelector('#visMetricValue'),
            descText: this.container.querySelector('#visDescText'),
            suitBox: this.container.querySelector('#visSuitBox')
        };
    }

    /**
     * Resolve which physical transducer mode to render given openPlotMetric & active sensor channel.
     */
    resolveMode(openPlotMetric, activeStation, channels) {
        if (openPlotMetric === 't0') return 'ntc';
        if (openPlotMetric === 'p0') return 'barometer';
        if (openPlotMetric === 'dt') return 'diff-tc';
        if (openPlotMetric === 'dp') return 'diff-p';
        if (openPlotMetric === 'rpm') return 'rpm';
        if (openPlotMetric === 'mdot') return 'mdot';
        const stId = (openPlotMetric === 'st3' || openPlotMetric === 'st5' || openPlotMetric === 'thrust')
            ? openPlotMetric
            : activeStation;
        const ch = channels[stId];
        return ch ? ch.sensorId : 'type-k';
    }

    setMode(mode, forceRebuild = false) {
        if (!forceRebuild && this.currentMode === mode) return;
        this.currentMode = mode;

        const keyMap = {
            ntc: 'ntc',
            barometer: 'baro',
            'diff-tc': 'difftc',
            'diff-p': 'diffp',
            'type-k': 'typek',
            pt100: 'pt100',
            bourdon: 'bourdon',
            capacitive: 'capacitive',
            'strain-gauge': 'strain',
            rpm: 'rpm',
            mdot: 'mdot'
        };
        const k = keyMap[mode] || 'typek';

        this.els.sectionLabel.textContent = t('visSectionLabel');
        this.els.deviceTitle.textContent = t(`visTitle_${k}`);
        this.els.metricLabel.textContent = t(`visMetric_${k}`);
        this.els.descText.textContent = t(`visDesc_${k}`);

        // Task 6: Factual Suitability / Limitations derived from SENSOR_SPECS
        const specIdMap = { ntc: 'ntc', barometer: 'barometer', 'diff-tc': 'diff-tc', 'diff-p': 'diff-p', 'type-k': 'type-k', pt100: 'pt100', bourdon: 'bourdon', capacitive: 'capacitive', 'strain-gauge': 'strain-gauge', rpm: 'hall-rpm', mdot: 'venturi' };
        const spec = SENSOR_SPECS[specIdMap[mode] || 'type-k'];
        const suit = (SUITABILITY_NOTES[mode] || SUITABILITY_NOTES['type-k'])[getLang()] || SUITABILITY_NOTES['type-k'].en;
        const fc = spec.defaults.tau > 0 ? (1 / (2 * Math.PI * spec.defaults.tau)).toFixed(2) : '∞';
        const bits = spec.defaults.adcBits;
        const lsbStr = bits === 'ideal'
            ? (spec.id === 'barometer' ? '0.5 mmHg' : spec.id === 'hall-rpm' ? '20 RPM' : '∞')
            : `${((spec.rangeMax - spec.rangeMin) / Math.pow(2, parseInt(bits, 10))).toFixed(2)} ${spec.unit}`;

        this.els.suitBox.innerHTML = `
            <div class="suit-meta mono">${t('suitFmt', { min: spec.rangeMin, max: spec.rangeMax.toLocaleString('en-US'), unit: spec.unit, fc, lsb: lsbStr, sigma: spec.defaults.sigma })}</div>
            <div class="suit-line"><strong class="val-green">${t('suitGoodLbl')}</strong> ${suit.good}</div>
            <div class="suit-line"><strong class="val-orange">${t('suitBadLbl')}</strong> ${suit.bad}</div>
        `;

        this.els.svgHost.innerHTML = this._buildModeSvg(mode);
    }

    updateLanguage() {
        if (this.currentMode) {
            this.setMode(this.currentMode, true);
        }
    }

    _buildModeSvg(mode) {
        if (mode === 'ntc') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- 5 V Voltage Divider Circuit -->
                <text x="86" y="18" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#facc15" text-anchor="middle">+5.0 V (${t('visSvgDivider')})</text>
                <line x1="86" y1="24" x2="86" y2="38" stroke="#facc15" stroke-width="2"/>

                <!-- NTC Thermistor Bead & Symbol -->
                <circle id="ntcGlow" cx="86" cy="56" r="22" fill="#38bdf8" opacity="0.18"/>
                <rect x="74" y="38" width="24" height="36" rx="10" fill="#181c23" stroke="#38bdf8" stroke-width="2" id="ntcBody"/>
                <path d="M70,66 L102,44 L106,44" fill="none" stroke="#facc15" stroke-width="1.6"/>
                <text x="42" y="54" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">${t('visSvgNtcBead')}</text>
                <text id="ntcTempLbl" x="42" y="67" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#e6e8ec" text-anchor="middle">288.2 K</text>

                <!-- Midpoint Node -> V_out tap -->
                <line x1="86" y1="74" x2="86" y2="94" stroke="#94a3b8" stroke-width="2"/>
                <circle cx="86" cy="84" r="3.5" fill="#22c55e"/>
                <line x1="86" y1="84" x2="210" y2="84" stroke="#22c55e" stroke-width="2"/>

                <!-- Fixed Reference Resistor R_ref = 10 kΩ -->
                <path d="M86,94 L78,99 L94,105 L78,111 L94,117 L86,122" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linejoin="round"/>
                <line x1="86" y1="122" x2="86" y2="134" stroke="#64748b" stroke-width="2"/>
                <line x1="74" y1="134" x2="98" y2="134" stroke="#64748b" stroke-width="2"/>
                <text x="128" y="112" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#8b929e">R_ref = 10 kΩ</text>

                <!-- Live Digital Resistance & Voltage Meter -->
                <rect x="210" y="34" width="154" height="84" rx="6" fill="#111317" stroke="#38bdf8" stroke-width="1.4"/>
                <text x="287" y="52" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">β = 3950 K · R₂₅ = 10 kΩ</text>
                <text id="ntcOhmText" x="287" y="76" font-family="ui-monospace, Consolas, monospace" font-size="13.5" font-weight="700" fill="#38bdf8" text-anchor="middle">15.70 kΩ</text>
                <line x1="224" y1="86" x2="350" y2="86" stroke="#22262e" stroke-width="1"/>
                <text id="ntcVoltText" x="287" y="106" font-family="ui-monospace, Consolas, monospace" font-size="12" font-weight="700" fill="#22c55e" text-anchor="middle">V_out = 1.95 V</text>
            </svg>`;
        }

        if (mode === 'barometer') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Scale ticks along left closed vacuum column -->
                <g stroke="#4b5563" stroke-width="1" font-family="ui-monospace, Consolas, monospace" font-size="8" fill="#6f7785">
                    <line x1="56" y1="26" x2="66" y2="26"/><text x="52" y="29" text-anchor="end">800</text>
                    <line x1="56" y1="60" x2="66" y2="60"/><text x="52" y="63" text-anchor="end">500</text>
                    <line x1="56" y1="94" x2="66" y2="94"/><text x="52" y="97" text-anchor="end">200</text>
                </g>

                <!-- Glass U-Tube Barometer Outline -->
                <path d="M78,20 L78,120 Q78,136 96,136 L144,136 Q162,136 162,120 L162,72"
                      fill="none" stroke="#475569" stroke-width="14" stroke-linecap="round"/>
                <path d="M78,20 L78,120 Q78,136 96,136 L144,136 Q162,136 162,120 L162,72"
                      fill="none" stroke="#0d1015" stroke-width="9.5" stroke-linecap="round"/>
                <!-- Sealed Vacuum Top Cap -->
                <rect x="70" y="13" width="16" height="6" rx="2" fill="#64748b"/>
                <text x="116" y="21" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e">${t('visSvgVacuum')}</text>

                <!-- Dynamic Mercury / Liquid Column -->
                <path id="baroLiquid" d="M78,30 L78,120 Q78,136 96,136 L144,136 Q162,136 162,120 L162,102"
                      fill="none" stroke="#38bdf8" stroke-width="8" stroke-linecap="round"/>

                <!-- Atmospheric P0 Pressure Arrow on Open Leg -->
                <path d="M162,42 L162,64 M157,58 L162,64 L167,58" fill="none" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>
                <text x="162" y="35" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#facc15" text-anchor="middle">${t('visSvgAtmP0')}</text>

                <!-- Live Height h & Pressure Readout Box -->
                <rect x="210" y="34" width="154" height="84" rx="6" fill="#111317" stroke="#38bdf8" stroke-width="1.4"/>
                <text x="287" y="52" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">h = P₀ / (ρ_Hg · g)</text>
                <text id="baroMmHgText" x="287" y="76" font-family="ui-monospace, Consolas, monospace" font-size="13.5" font-weight="700" fill="#38bdf8" text-anchor="middle">760.0 mmHg</text>
                <line x1="224" y1="86" x2="350" y2="86" stroke="#22262e" stroke-width="1"/>
                <text id="baroKpaText" x="287" y="106" font-family="ui-monospace, Consolas, monospace" font-size="11.5" font-weight="700" fill="#facc15" text-anchor="middle">P₀ = 101.33 kPa</text>
            </svg>`;
        }

        if (mode === 'diff-tc') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <defs>
                    <radialGradient id="dtcHotGlow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stop-color="#fef08a" stop-opacity="0.9"/>
                        <stop offset="50%" stop-color="#f97316" stop-opacity="0.6"/>
                        <stop offset="100%" stop-color="#ef4444" stop-opacity="0"/>
                    </radialGradient>
                </defs>
                <!-- Left: Inlet Cold Junction (T2) -->
                <circle cx="56" cy="52" r="20" fill="#38bdf8" opacity="0.16"/>
                <!-- Right: Exit Hot Junction (T5) -->
                <circle id="dtcHotHalo" cx="324" cy="52" r="28" fill="url(#dtcHotGlow)" opacity="0.8"/>

                <!-- Common Chromel (+) bridge wire between T2 and T5 -->
                <line x1="56" y1="52" x2="324" y2="52" stroke="#facc15" stroke-width="3"/>
                <text x="190" y="42" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#facc15" text-anchor="middle">Chromel (+) Bridge</text>

                <!-- Alumel (-) leads going down to Differential Voltmeter -->
                <path d="M56,52 L56,112 L134,112" fill="none" stroke="#38bdf8" stroke-width="2.6"/>
                <path d="M324,52 L324,112 L246,112" fill="none" stroke="#38bdf8" stroke-width="2.6"/>
                <text x="95" y="128" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">Alumel (−)</text>
                <text x="285" y="128" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">Alumel (−)</text>

                <!-- Junction Beads -->
                <circle cx="56" cy="52" r="8" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1.5"/>
                <circle id="dtcHotBead" cx="324" cy="52" r="9" fill="#f97316" stroke="#fef08a" stroke-width="1.5"/>
                <text x="56" y="20" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#38bdf8" text-anchor="middle">${t('visSvgInletT2')}</text>
                <text id="dtcT2Lbl" x="56" y="33" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#e6e8ec" text-anchor="middle">288.2 K</text>
                <text x="324" y="20" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#f97316" text-anchor="middle">${t('visSvgExitT5')}</text>
                <text id="dtcT5Lbl" x="324" y="33" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#e6e8ec" text-anchor="middle">1100.5 K</text>

                <!-- Center Differential Millivoltmeter -->
                <rect x="134" y="88" width="112" height="48" rx="6" fill="#111317" stroke="#facc15" stroke-width="1.5"/>
                <text id="dtcMvText" x="190" y="109" font-family="ui-monospace, Consolas, monospace" font-size="13" font-weight="700" fill="#facc15" text-anchor="middle">33.30 mV</text>
                <text id="dtcDtText" x="190" y="126" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#9aa1ad" text-anchor="middle">ΔT = 812.3 K</text>
            </svg>`;
        }

        if (mode === 'diff-p') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Differential Pressure Chamber -->
                <rect x="44" y="26" width="166" height="92" rx="8" fill="#14171d" stroke="#475569" stroke-width="1.8"/>

                <!-- Left Port: Inlet Pressure P2 -->
                <rect x="18" y="64" width="26" height="16" rx="2" fill="#2a2e36" stroke="#38bdf8" stroke-width="1.2"/>
                <path d="M24,72 L42,72 M37,68 L42,72 L37,76" fill="none" stroke="#38bdf8" stroke-width="1.6"/>
                <text x="34" y="54" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">${t('visSvgInletP2')}</text>
                <text id="dpP2Lbl" x="78" y="76" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#38bdf8" text-anchor="middle">101.3 kPa</text>

                <!-- Right Port: Turbine Exit Pressure P5 -->
                <rect x="210" y="64" width="26" height="16" rx="2" fill="#2a2e36" stroke="#f97316" stroke-width="1.2"/>
                <path d="M230,72 L212,72 M217,68 L212,72 L217,76" fill="none" stroke="#f97316" stroke-width="1.6"/>
                <text x="220" y="54" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#f97316" text-anchor="middle">${t('visSvgExitP5')}</text>
                <text id="dpP5Lbl" x="176" y="76" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#f97316" text-anchor="middle">320.7 kPa</text>

                <!-- Central Flexible Metal Diaphragm (bows left when P5 > P2) -->
                <line x1="127" y1="28" x2="127" y2="116" stroke="#2a2e36" stroke-width="1" stroke-dasharray="3 3"/>
                <path id="dpDiaphragm" d="M127,28 Q104,72 127,116" fill="none" stroke="#facc15" stroke-width="4" stroke-linecap="round"/>
                <text x="127" y="135" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#facc15" text-anchor="middle">${t('visSvgFlexDia')}</text>

                <!-- Right Digital ΔP & EPR Readout Box -->
                <rect x="246" y="30" width="122" height="84" rx="6" fill="#111317" stroke="#38bdf8" stroke-width="1.4"/>
                <text x="307" y="48" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">ΔP = P₅ − P₂</text>
                <text id="dpValText" x="307" y="72" font-family="ui-monospace, Consolas, monospace" font-size="13" font-weight="700" fill="#38bdf8" text-anchor="middle">219.4 kPa</text>
                <line x1="258" y1="82" x2="356" y2="82" stroke="#22262e" stroke-width="1"/>
                <text id="dpEprText" x="307" y="102" font-family="ui-monospace, Consolas, monospace" font-size="12" font-weight="700" fill="#facc15" text-anchor="middle">EPR = 3.17</text>
            </svg>`;
        }

        if (mode === 'type-k') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <defs>
                    <radialGradient id="tcGlow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stop-color="#fef08a" stop-opacity="0.95"/>
                        <stop offset="45%" stop-color="#f97316" stop-opacity="0.65"/>
                        <stop offset="100%" stop-color="#ef4444" stop-opacity="0"/>
                    </radialGradient>
                </defs>
                <!-- Hot exhaust flame glow -->
                <circle id="tcHotHalo" cx="62" cy="74" r="32" fill="url(#tcGlow)" opacity="0.7"/>
                <!-- Chromel (+) & Alumel (-) dissimilar wires -->
                <path d="M62,74 L130,44 L236,44" fill="none" stroke="#facc15" stroke-width="3" stroke-linecap="round"/>
                <path d="M62,74 L130,104 L236,104" fill="none" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/>
                <!-- Welded Hot Junction bead -->
                <circle id="tcBead" cx="62" cy="74" r="9" fill="#f97316" stroke="#fef08a" stroke-width="1.6"/>
                <text x="62" y="122" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#facc15" text-anchor="middle">${t('visSvgHotJunc')}</text>
                <text id="tcTempTag" x="62" y="136" font-family="ui-monospace, Consolas, monospace" font-size="10" fill="#e6e8ec" text-anchor="middle">1100.5 K</text>

                <!-- Wire metal labels -->
                <text x="172" y="36" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#facc15" text-anchor="middle">Chromel (+)</text>
                <text x="172" y="119" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#38bdf8" text-anchor="middle">Alumel (−)</text>

                <!-- Cold Junction Reference Block -->
                <rect x="234" y="30" width="38" height="88" rx="4" fill="#181c23" stroke="#3c424d" stroke-width="1.3"/>
                <text x="253" y="72" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">${t('visSvgColdRef')}</text>
                <text x="253" y="86" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">273 K</text>

                <!-- Leads to Mini Voltmeter -->
                <path d="M272,44 L302,44 L302,55" fill="none" stroke="#9aa1ad" stroke-width="1.8"/>
                <path d="M272,104 L302,104 L302,93" fill="none" stroke="#9aa1ad" stroke-width="1.8"/>

                <!-- Live Seebeck Millivoltmeter -->
                <rect x="284" y="55" width="84" height="38" rx="5" fill="#111317" stroke="#facc15" stroke-width="1.4"/>
                <text id="tcMvText" x="326" y="78" font-family="ui-monospace, Consolas, monospace" font-size="12.5" font-weight="700" fill="#facc15" text-anchor="middle">33.9 mV</text>
            </svg>`;
        }

        if (mode === 'pt100') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Animated thermal lag waves approaching protective sheath -->
                <g id="ptHeatWaves" stroke="#f97316" fill="none" stroke-width="1.6" stroke-linecap="round">
                    <path class="pt-wave" d="M24,46 Q32,74 24,102" opacity="0.7"/>
                    <path class="pt-wave" d="M40,42 Q48,74 40,106" opacity="0.55"/>
                    <path class="pt-wave" d="M56,38 Q64,74 56,110" opacity="0.4"/>
                </g>
                <!-- Protective Ceramic / Inconel Sheath -->
                <path d="M84,42 L232,42 L232,106 L84,106 Q68,106 68,74 Q68,42 84,42 Z" fill="#181c23" stroke="#64748b" stroke-width="2"/>
                <text x="150" y="32" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#8b929e" text-anchor="middle">${t('visSvgSheath')} (τ = 1.8 s)</text>

                <!-- Platinum Resistance Coil inside sheath -->
                <path id="ptCoil" d="M90,74 L102,74 L108,58 L118,90 L128,58 L138,90 L148,58 L158,90 L168,58 L178,90 L188,58 L198,90 L204,74 L268,74"
                      fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linejoin="round"/>
                <text x="150" y="122" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#38bdf8" text-anchor="middle">${t('visSvgPtCoil')}</text>

                <!-- Ohmmeter Readout Box -->
                <rect id="ptMeterBox" x="268" y="48" width="100" height="52" rx="5" fill="#111317" stroke="#38bdf8" stroke-width="1.5"/>
                <text id="ptOhmText" x="318" y="72" font-family="ui-monospace, Consolas, monospace" font-size="13" font-weight="700" fill="#38bdf8" text-anchor="middle">381.2 Ω</text>
                <text id="ptSatText" x="318" y="90" font-family="ui-monospace, Consolas, monospace" font-size="8.5" font-weight="700" fill="#ef4444" text-anchor="middle" opacity="0">${t('visSvgOverTemp')}</text>
            </svg>`;
        }

        if (mode === 'bourdon') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Pressure inlet port -->
                <rect x="34" y="114" width="32" height="16" rx="2" fill="#2a2e36" stroke="#64748b" stroke-width="1.2"/>
                <text x="50" y="142" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#38bdf8" text-anchor="middle">P3 IN</text>
                <!-- Flexing C-shaped Bourdon Tube -->
                <path id="bourdonTube" d="M50,114 C14,88 18,22 86,24 C138,26 154,68 134,98"
                      fill="none" stroke="#d97706" stroke-width="9" stroke-linecap="round"/>
                <path id="bourdonTubeInner" d="M50,114 C14,88 18,22 86,24 C138,26 154,68 134,98"
                      fill="none" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round" opacity="0.65"/>
                <text x="84" y="14" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#facc15" text-anchor="middle">${t('visSvgTube')}</text>

                <!-- Linkage Rod & Sector Gear -->
                <line id="bourdonLink" x1="134" y1="98" x2="180" y2="86" stroke="#94a3b8" stroke-width="2"/>
                <circle cx="186" cy="86" r="14" fill="#1c1f24" stroke="#64748b" stroke-width="1.5" stroke-dasharray="4 2"/>
                <text x="186" y="114" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">${t('visSvgGear')}</text>

                <!-- Analog Dial Face -->
                <circle cx="292" cy="76" r="56" fill="#111317" stroke="#3c424d" stroke-width="2"/>
                <path d="M252,106 A50,50 0 1,1 332,106" fill="none" stroke="#2a2e36" stroke-width="4"/>
                <text x="252" y="118" font-family="ui-monospace, Consolas, monospace" font-size="8" fill="#8b929e" text-anchor="middle">0</text>
                <text x="292" y="34" font-family="ui-monospace, Consolas, monospace" font-size="8" fill="#8b929e" text-anchor="middle">600</text>
                <text x="334" y="118" font-family="ui-monospace, Consolas, monospace" font-size="8" fill="#ef4444" text-anchor="middle">1200</text>

                <!-- True Pressure Ghost Needle (Yellow) vs Hysteresis Pointer (Cyan) -->
                <line id="bourdonTrueNeedle" x1="292" y1="76" x2="292" y2="32" stroke="#facc15" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.75"/>
                <line id="bourdonMeasNeedle" x1="292" y1="76" x2="292" y2="30" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round"/>
                <circle cx="292" cy="76" r="4.5" fill="#e6e8ec"/>
                <text id="bourdonDialVal" x="292" y="108" font-family="ui-monospace, Consolas, monospace" font-size="10" font-weight="700" fill="#38bdf8" text-anchor="middle">815 kPa</text>
            </svg>`;
        }

        if (mode === 'capacitive') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Housing -->
                <rect x="46" y="20" width="170" height="108" rx="6" fill="#14171d" stroke="#3c424d" stroke-width="1.5"/>
                <!-- Fixed Top Electrode -->
                <rect x="64" y="34" width="134" height="10" rx="2" fill="#facc15"/>
                <text x="131" y="14" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#facc15" text-anchor="middle">${t('visSvgFixedPlate')}</text>

                <!-- Dielectric Gap Indicator -->
                <line id="capGapLine" x1="131" y1="46" x2="131" y2="86" stroke="#f97316" stroke-width="1.5" stroke-dasharray="3 2"/>
                <text id="capGapText" x="166" y="70" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#f97316">d = 12.0 µm</text>

                <!-- Flexing Diaphragm Plate -->
                <path id="capDiaphragm" d="M64,92 Q131,72 198,92" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
                <text x="131" y="142" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#38bdf8" text-anchor="middle">${t('visSvgDiaphragm')} ← P3</text>
                <!-- Pressure upward arrows -->
                <g stroke="#38bdf8" stroke-width="1.5" fill="none" opacity="0.7">
                    <path d="M96,120 L96,102 M92,107 L96,102 L100,107"/>
                    <path d="M131,120 L131,98 M127,103 L131,98 L135,103"/>
                    <path d="M166,120 L166,102 M162,107 L166,102 L170,107"/>
                </g>

                <!-- Digital Capacitance Bridge Output -->
                <path d="M198,39 L246,39 L246,54" fill="none" stroke="#facc15" stroke-width="1.6"/>
                <path d="M198,92 L246,92 L246,98" fill="none" stroke="#38bdf8" stroke-width="1.6"/>
                <rect x="236" y="54" width="130" height="44" rx="5" fill="#111317" stroke="#38bdf8" stroke-width="1.4"/>
                <text id="capPfText" x="301" y="74" font-family="ui-monospace, Consolas, monospace" font-size="13" font-weight="700" fill="#38bdf8" text-anchor="middle">96.4 pF</text>
                <text x="301" y="90" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">C = ε·A / d</text>
            </svg>`;
        }

        if (mode === 'strain-gauge') {
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Left: Cantilever Load Beam + Bonded Foil Strain Gauge -->
                <rect x="18" y="34" width="16" height="86" rx="2" fill="#2a2e36" stroke="#64748b" stroke-width="1.2"/>
                <path id="sgBeam" d="M34,68 Q96,68 156,78 L156,92 Q96,82 34,82 Z" fill="#475569" stroke="#94a3b8" stroke-width="1.2"/>
                <!-- Bonded foil gauge grid -->
                <path id="sgFoil" d="M60,70 L66,65 L72,73 L78,65 L84,73 L90,65 L96,71" fill="none" stroke="#22c55e" stroke-width="1.8"/>
                <!-- Thrust Force Arrow -->
                <path id="sgForceArrow" d="M148,30 L148,68 M142,60 L148,68 L154,60" fill="none" stroke="#f97316" stroke-width="2.2" stroke-linecap="round"/>
                <text id="sgForceLbl" x="148" y="22" font-family="ui-monospace, Consolas, monospace" font-size="9.5" fill="#f97316" text-anchor="middle">F = 12,012 N</text>
                <text x="92" y="134" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#8b929e" text-anchor="middle">${t('visSvgLoadBeam')}</text>

                <!-- Right: Diamond Wheatstone Bridge (R1, R2, R3, R4) -->
                <g transform="translate(274, 72)">
                    <!-- Bridge excitation V_ex = 10V -->
                    <text x="0" y="-52" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">+10 V</text>
                    <text x="0" y="61" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">GND</text>

                    <!-- 4 Bridge Arms -->
                    <line id="wbArm1" x1="0" y1="-44" x2="-48" y2="0" stroke="#22c55e" stroke-width="3"/>
                    <line id="wbArm2" x1="0" y1="-44" x2="48"  y2="0" stroke="#475569" stroke-width="2.2"/>
                    <line id="wbArm3" x1="-48" y1="0"  x2="0"  y2="44" stroke="#475569" stroke-width="2.2"/>
                    <line id="wbArm4" x1="48"  y1="0"  x2="0"  y2="44" stroke="#475569" stroke-width="2.2"/>

                    <!-- Labels -->
                    <text x="-34" y="-26" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#d4d8e0" text-anchor="end">R1</text>
                    <text x="34"  y="-26" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#d4d8e0" text-anchor="start">R2</text>
                    <text x="-34" y="34"  font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#d4d8e0" text-anchor="end">R3</text>
                    <text x="34"  y="34"  font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#d4d8e0" text-anchor="start">R4</text>

                    <!-- Center Differential Output V_out -->
                    <rect x="-38" y="-13" width="76" height="26" rx="4" fill="#111317" stroke="#22c55e" stroke-width="1.3"/>
                    <text id="wbMvText" x="0" y="4" font-family="ui-monospace, Consolas, monospace" font-size="10.5" font-weight="700" fill="#22c55e" text-anchor="middle">3.00 mV</text>

                    <!-- Corner nodes -->
                    <circle cx="0" cy="-44" r="3" fill="#e6e8ec"/>
                    <circle cx="0" cy="44"  r="3" fill="#e6e8ec"/>
                    <circle cx="-48" cy="0" r="3" fill="#e6e8ec"/>
                    <circle cx="48"  cy="0" r="3" fill="#e6e8ec"/>
                </g>
            </svg>`;
        }

        if (mode === 'rpm') {
            const gearPath = buildGearPath(76, 74, 34, 46, 12);
            return `
            <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
                <!-- Spinning 12-Tooth Ferromagnetic Gear -->
                <g id="hallGear" transform="rotate(0 76 74)">
                    <path d="${gearPath}" fill="#2c333e" stroke="#94a3b8" stroke-width="1.4"/>
                    <circle cx="76" cy="74" r="14" fill="#111317" stroke="#64748b" stroke-width="1.5"/>
                    <circle cx="76" cy="48" r="2.6" fill="#facc15"/>
                </g>
                <text x="76" y="138" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#8b929e" text-anchor="middle">Z = 60 TEETH</text>

                <!-- Stationary Hall-Effect Probe -->
                <rect x="132" y="64" width="38" height="20" rx="3" fill="#1c1f24" stroke="#38bdf8" stroke-width="1.5"/>
                <circle id="hallLed" cx="144" cy="74" r="4" fill="#22c55e"/>
                <text x="151" y="56" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#38bdf8" text-anchor="middle">${t('visSvgHallProbe')}</text>

                <!-- Live Square-Wave Oscilloscope Window -->
                <rect x="184" y="28" width="182" height="90" rx="5" fill="#111317" stroke="#2a2e36" stroke-width="1.3"/>
                <line x1="184" y1="73" x2="366" y2="73" stroke="#22262e" stroke-width="1" stroke-dasharray="3 3"/>
                <path id="hallWavePath" d="" fill="none" stroke="#22c55e" stroke-width="2" stroke-linejoin="miter"/>
                <text x="275" y="20" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#22c55e" text-anchor="middle">${t('visSvgPulseOut')}</text>
                <text id="hallFreqText" x="275" y="135" font-family="ui-monospace, Consolas, monospace" font-size="10" font-weight="700" fill="#facc15" text-anchor="middle">2,400 Hz</text>
            </svg>`;
        }

        // mdot — Venturi Differential-Pressure Flowmeter
        return `
        <svg class="vis-svg" viewBox="0 0 380 150" aria-hidden="true">
            <!-- Converging-Diverging Venturi Duct -->
            <path d="M24,22 L110,22 L162,38 L218,38 L270,22 L356,22" fill="none" stroke="#94a3b8" stroke-width="2.4"/>
            <path d="M24,78 L110,78 L162,62 L218,62 L270,78 L356,78" fill="none" stroke="#94a3b8" stroke-width="2.4"/>
            <text x="190" y="14" font-family="ui-monospace, Consolas, monospace" font-size="9" fill="#8b929e" text-anchor="middle">${t('visSvgVenturi')}</text>

            <!-- Animated Airflow Particles in Venturi -->
            <g id="venturiDots" fill="#38bdf8">
                <circle class="v-dot" cx="50" cy="50" r="3"/>
                <circle class="v-dot" cx="100" cy="50" r="3"/>
                <circle class="v-dot" cx="150" cy="50" r="3"/>
                <circle class="v-dot" cx="200" cy="50" r="3"/>
                <circle class="v-dot" cx="250" cy="50" r="3"/>
                <circle class="v-dot" cx="300" cy="50" r="3"/>
            </g>

            <!-- U-Tube Manometer connected to Inlet (P1) and Throat (P2) -->
            <path d="M90,78 L90,126 Q90,138 104,138 L176,138 Q190,138 190,126 L190,62"
                  fill="none" stroke="#3c424d" stroke-width="9" stroke-linecap="round"/>
            <path id="manometerLiquid" d="M90,108 L90,126 Q90,138 104,138 L176,138 Q190,138 190,126 L190,82"
                  fill="none" stroke="#38bdf8" stroke-width="5.5" stroke-linecap="round"/>
            <text x="140" y="128" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#facc15" text-anchor="middle">${t('visSvgManometer')}</text>

            <!-- Live ΔP Readout Box -->
            <rect x="230" y="92" width="132" height="44" rx="5" fill="#111317" stroke="#38bdf8" stroke-width="1.3"/>
            <text id="venturiDpText" x="296" y="112" font-family="ui-monospace, Consolas, monospace" font-size="12.5" font-weight="700" fill="#38bdf8" text-anchor="middle">14.2 kPa</text>
            <text x="296" y="128" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="#8b929e" text-anchor="middle">ΔP ∝ ṁ² / (2ρ₀)</text>
        </svg>`;
    }

    /**
     * Advance live 2D sensor physics animation (only called while drawer is open!).
     */
    update(cycle, readings, channels, openPlotMetric, activeStation, dt, isRunning = true) {
        if (!cycle || !openPlotMetric) return;

        const mode = this.resolveMode(openPlotMetric, activeStation, channels);
        if (this.currentMode !== mode) {
            this.setMode(mode, false);
        }

        const runMult = isRunning ? 1 : 0;
        this.phase = (this.phase + dt * runMult) % 1000;

        if (mode === 'ntc') {
            const T0 = Math.max(150, cycle.T0);
            // Standard 10 kΩ @ 298.15 K NTC thermistor, Beta = 3950 K
            const R_ohm = 10000 * Math.exp(3950 * (1 / T0 - 1 / 298.15));
            const R_kOhm = R_ohm / 1000;
            const vOut = 5.0 * (10000 / (R_ohm + 10000));

            this.els.metricValue.textContent = `${fmtEn(R_kOhm, 2)} kΩ · ${fmtEn(vOut, 2)} V`;
            this.els.metricValue.className = 'vis-metric-val mono val-cyan';

            // Thermal color shift from cold altitude blue (216 K) to hot day amber (318 K)
            const warmNorm = Math.min(1, Math.max(0, (T0 - 215) / 105));
            const col = warmNorm > 0.65 ? '#facc15' : '#38bdf8';

            const glow = this.container.querySelector('#ntcGlow');
            const body = this.container.querySelector('#ntcBody');
            const tLbl = this.container.querySelector('#ntcTempLbl');
            const ohmEl = this.container.querySelector('#ntcOhmText');
            const vEl = this.container.querySelector('#ntcVoltText');
            if (glow) glow.setAttribute('fill', col);
            if (body) body.setAttribute('stroke', col);
            if (tLbl) tLbl.textContent = `${fmtEn(T0, 1)} K`;
            if (ohmEl) ohmEl.textContent = R_kOhm >= 100 ? `${fmtEn(R_kOhm, 1)} kΩ` : `${fmtEn(R_kOhm, 2)} kΩ`;
            if (vEl) vEl.textContent = `V_out = ${fmtEn(vOut, 2)} V`;
            return;
        }

        if (mode === 'barometer') {
            const P0_Pa = cycle.P0;
            // Mercury column height h = P0 / (rho_Hg * g), rho_Hg = 13595 kg/m³, g = 9.80665 m/s²
            const h_m = P0_Pa / (13595 * 9.80665);
            const h_mmHg = h_m * 1000;

            this.els.metricValue.textContent = `${fmtEn(h_mmHg, 1)} mmHg`;
            this.els.metricValue.className = 'vis-metric-val mono val-cyan';

            // Map 0..800 mmHg to left column Y: 112 (low) .. 26 (high)
            const frac = Math.min(1, Math.max(0, h_mmHg / 800));
            const yLeft = 112 - frac * 86;
            const yRight = 92 + frac * 16;

            const liq = this.container.querySelector('#baroLiquid');
            const mmEl = this.container.querySelector('#baroMmHgText');
            const kpaEl = this.container.querySelector('#baroKpaText');
            if (liq) {
                liq.setAttribute('d', `M78,${yLeft.toFixed(1)} L78,120 Q78,136 96,136 L144,136 Q162,136 162,120 L162,${yRight.toFixed(1)}`);
            }
            if (mmEl) mmEl.textContent = `${fmtEn(h_mmHg, 1)} mmHg`;
            if (kpaEl) kpaEl.textContent = `P₀ = ${fmtEn(cycle.P0_kPa, 2)} kPa`;
            return;
        }

        if (mode === 'diff-tc') {
            const dT = cycle.T5 - cycle.T2;
            const emfMv = Math.max(0, 0.041 * dT);
            const heatNorm = Math.min(1, Math.max(0, dT / 1100));

            this.els.metricValue.textContent = `${fmtEn(emfMv, 2)} mV · ΔT ${fmtEn(dT, 1)} K`;
            this.els.metricValue.className = 'vis-metric-val mono val-yellow';

            const halo = this.container.querySelector('#dtcHotHalo');
            const bead = this.container.querySelector('#dtcHotBead');
            const t2El = this.container.querySelector('#dtcT2Lbl');
            const t5El = this.container.querySelector('#dtcT5Lbl');
            const mvEl = this.container.querySelector('#dtcMvText');
            const dtEl = this.container.querySelector('#dtcDtText');
            if (halo) {
                const pulse = 1 + 0.07 * Math.sin(this.phase * 6);
                halo.setAttribute('r', ((18 + 16 * heatNorm) * pulse).toFixed(1));
            }
            if (bead) bead.setAttribute('fill', heatNorm > 0.7 ? '#ef4444' : '#f97316');
            if (t2El) t2El.textContent = `${fmtEn(cycle.T2, 1)} K`;
            if (t5El) t5El.textContent = `${fmtEn(cycle.T5, 1)} K`;
            if (mvEl) mvEl.textContent = `${fmtEn(emfMv, 2)} mV`;
            if (dtEl) dtEl.textContent = `ΔT = ${fmtEn(dT, 1)} K`;
            return;
        }

        if (mode === 'diff-p') {
            const dP_kPa = cycle.P5_kPa - cycle.P2_kPa;
            const epr = cycle.P2_kPa > 0 ? cycle.P5_kPa / cycle.P2_kPa : 1;

            this.els.metricValue.textContent = `${fmtEn(dP_kPa, 1)} kPa · EPR ${fmtEn(epr, 2)}`;
            this.els.metricValue.className = 'vis-metric-val mono val-cyan';

            const bowPx = Math.max(-28, Math.min(28, -(dP_kPa / 400) * 28));
            const dia = this.container.querySelector('#dpDiaphragm');
            const p2El = this.container.querySelector('#dpP2Lbl');
            const p5El = this.container.querySelector('#dpP5Lbl');
            const dpEl = this.container.querySelector('#dpValText');
            const eprEl = this.container.querySelector('#dpEprText');
            if (dia) dia.setAttribute('d', `M127,28 Q${(127 + bowPx).toFixed(1)},72 127,116`);
            if (p2El) p2El.textContent = `${fmtEn(cycle.P2_kPa, 1)} kPa`;
            if (p5El) p5El.textContent = `${fmtEn(cycle.P5_kPa, 1)} kPa`;
            if (dpEl) dpEl.textContent = `${fmtEn(dP_kPa, 1)} kPa`;
            if (eprEl) eprEl.textContent = `EPR = ${fmtEn(epr, 2)}`;
            return;
        }

        if (mode === 'type-k') {
            const r = readings.st5;
            const T = r ? r.yLag : cycle.T5;
            const seebeckMv = Math.max(0, 0.041 * (T - 273.15)); // ~41 µV/K Type-K sensitivity
            const heatNorm = Math.min(1, Math.max(0, (T - 600) / 750));

            this.els.metricValue.textContent = `${fmtEn(seebeckMv, 2)} mV`;
            this.els.metricValue.className = 'vis-metric-val mono val-yellow';

            const halo = this.container.querySelector('#tcHotHalo');
            const bead = this.container.querySelector('#tcBead');
            const mvEl = this.container.querySelector('#tcMvText');
            const tEl = this.container.querySelector('#tcTempTag');
            if (halo) {
                const pulse = 1 + 0.08 * Math.sin(this.phase * 6);
                halo.setAttribute('r', ((18 + 22 * heatNorm) * pulse).toFixed(1));
                halo.setAttribute('opacity', (0.3 + 0.65 * heatNorm).toFixed(2));
            }
            if (bead) {
                bead.setAttribute('fill', heatNorm > 0.65 ? '#ef4444' : '#f97316');
            }
            if (mvEl) mvEl.textContent = `${fmtEn(seebeckMv, 2)} mV`;
            if (tEl) tEl.textContent = `${fmtEn(T, 1)} K`;
            return;
        }

        if (mode === 'pt100') {
            const r = readings.st5;
            const T = r ? Math.min(r.isSaturated ? 1123 : 2000, r.yLag) : cycle.T5;
            const Tc = T - 273.15;
            // Standard Callendar-Van Dusen equation for PT100 (R0 = 100 Ω)
            const R_ohm = 100 * (1 + 3.9083e-3 * Tc - 5.775e-7 * Tc * Tc);
            const isSat = r ? r.isSaturated : cycle.T5 > 1123;

            this.els.metricValue.textContent = `${fmtEn(R_ohm, 1)} Ω`;
            this.els.metricValue.className = `vis-metric-val mono ${isSat ? 'val-red' : 'val-cyan'}`;

            const ohmEl = this.container.querySelector('#ptOhmText');
            const satEl = this.container.querySelector('#ptSatText');
            const boxEl = this.container.querySelector('#ptMeterBox');
            const waves = this.container.querySelectorAll('.pt-wave');

            if (ohmEl) ohmEl.textContent = `${fmtEn(R_ohm, 1)} Ω`;
            if (satEl) satEl.setAttribute('opacity', isSat ? '1' : '0');
            if (boxEl) boxEl.setAttribute('stroke', isSat ? '#ef4444' : '#38bdf8');
            waves.forEach((w, i) => {
                const shift = ((this.phase * 14 + i * 10) % 24) - 6;
                w.setAttribute('transform', `translate(${shift.toFixed(1)},0)`);
            });
            return;
        }

        if (mode === 'bourdon') {
            const r = readings.st3;
            const pTrue = r ? r.xTrue : cycle.P3_kPa;
            const pHyst = r ? r.yHyst : pTrue;
            const hystGap = pHyst - pTrue;

            this.els.metricValue.textContent = `${hystGap >= 0 ? '+' : ''}${fmtEn(hystGap, 1)} kPa`;
            this.els.metricValue.className = `vis-metric-val mono ${Math.abs(hystGap) > 5 ? 'val-orange' : 'val-cyan'}`;

            // Physical uncoiling of C-tube tip with pressure (0..1200 kPa)
            const norm = Math.min(1.05, Math.max(0, pHyst / 1200));
            const tipX = 130 + norm * 16;
            const tipY = 104 - norm * 22;
            const tubeD = `M50,114 C14,88 18,22 86,24 C${(132 + norm * 12).toFixed(1)},26 ${(150 + norm * 14).toFixed(1)},${(66 - norm * 10).toFixed(1)} ${tipX.toFixed(1)},${tipY.toFixed(1)}`;

            const tube = this.container.querySelector('#bourdonTube');
            const tubeIn = this.container.querySelector('#bourdonTubeInner');
            const link = this.container.querySelector('#bourdonLink');
            if (tube) tube.setAttribute('d', tubeD);
            if (tubeIn) tubeIn.setAttribute('d', tubeD);
            if (link) {
                link.setAttribute('x1', tipX.toFixed(1));
                link.setAttribute('y1', tipY.toFixed(1));
            }

            // Dial needles: -135 deg (0 kPa) to +135 deg (1200 kPa)
            const setNeedle = (id, pVal, len) => {
                const el = this.container.querySelector(id);
                if (!el) return;
                const clamped = Math.min(1200, Math.max(0, pVal));
                const deg = -135 + (clamped / 1200) * 270;
                const rad = ((deg - 90) * Math.PI) / 180;
                el.setAttribute('x2', (292 + len * Math.cos(rad)).toFixed(1));
                el.setAttribute('y2', (76 + len * Math.sin(rad)).toFixed(1));
            };
            setNeedle('#bourdonTrueNeedle', pTrue, 43);
            setNeedle('#bourdonMeasNeedle', r ? r.yMeas : pHyst, 45);

            const dialVal = this.container.querySelector('#bourdonDialVal');
            if (dialVal) dialVal.textContent = `${fmtEn(r ? r.yMeas : pHyst, 0)} kPa`;
            return;
        }

        if (mode === 'capacitive') {
            const r = readings.st3;
            const p = r ? r.yLag : cycle.P3_kPa;
            const norm = Math.min(1, Math.max(0, p / 1500));
            // Gap shrinks from d0 = 20 µm down to 8 µm -> C = 50 * (20 / d) pF
            const d_um = 20 - norm * 12;
            const c_pF = 50 * (20 / d_um);

            this.els.metricValue.textContent = `${fmtEn(c_pF, 1)} pF`;
            this.els.metricValue.className = 'vis-metric-val mono val-cyan';

            const bowY = 92 - norm * 32;
            const dia = this.container.querySelector('#capDiaphragm');
            const gapLine = this.container.querySelector('#capGapLine');
            const gapTxt = this.container.querySelector('#capGapText');
            const pfTxt = this.container.querySelector('#capPfText');
            if (dia) dia.setAttribute('d', `M64,92 Q131,${bowY.toFixed(1)} 198,92`);
            if (gapLine) gapLine.setAttribute('y2', ((92 + bowY) / 2).toFixed(1));
            if (gapTxt) gapTxt.textContent = `d = ${fmtEn(d_um, 1)} µm`;
            if (pfTxt) pfTxt.textContent = `${fmtEn(c_pF, 1)} pF`;
            return;
        }

        if (mode === 'strain-gauge') {
            const r = readings.thrust;
            const ch = channels.thrust;
            const F = r ? r.xTrue : cycle.F;
            const bridgeMode = (ch && ch.config.bridgeMode) || 'quarter';
            const vOut = r && r.bridgeInfo ? r.bridgeInfo.vOut_mV : 0;

            this.els.metricValue.textContent = `${fmtEn(vOut, 2)} mV`;
            this.els.metricValue.className = 'vis-metric-val mono val-green';

            // Beam elastic deflection proportional to thrust F (0..25000 N)
            const bend = Math.min(1, Math.max(0, F / 25000)) * 20;
            const beam = this.container.querySelector('#sgBeam');
            const foil = this.container.querySelector('#sgFoil');
            const fLbl = this.container.querySelector('#sgForceLbl');
            const mvEl = this.container.querySelector('#wbMvText');

            if (beam) {
                beam.setAttribute('d', `M34,68 Q96,68 156,${(68 + bend).toFixed(1)} L156,${(82 + bend).toFixed(1)} Q96,82 34,82 Z`);
            }
            if (foil) {
                foil.setAttribute('transform', `translate(0,${(bend * 0.12).toFixed(1)})`);
            }
            if (fLbl) fLbl.textContent = `F = ${fmtEn(F, 0)} N`;
            if (mvEl) mvEl.textContent = `${fmtEn(vOut, 2)} mV`;

            // Highlight active Wheatstone bridge arms (Quarter=1, Half=2, Full=4)
            const activeCount = bridgeMode === 'full' ? 4 : bridgeMode === 'half' ? 2 : 1;
            for (let i = 1; i <= 4; i++) {
                const arm = this.container.querySelector(`#wbArm${i}`);
                if (!arm) continue;
                const active = i <= activeCount;
                arm.setAttribute('stroke', active ? '#22c55e' : '#475569');
                arm.setAttribute('stroke-width', active ? '3.2' : '2');
            }
            return;
        }

        if (mode === 'rpm') {
            const r = readings.rpm;
            const rpm = r ? r.yMeas : cycle.rpm;
            const freqHz = (r && r.extras && Number.isFinite(r.extras.freqHz)) ? r.extras.freqHz : rpm;

            this.els.metricValue.textContent = `${fmtEn(freqHz, 0)} Hz`;
            this.els.metricValue.className = 'vis-metric-val mono val-yellow';

            // Visually legible scaled angular speed proportional to RPM
            const degPerSec = (rpm / 60) * 1.1;
            this.gearAngleDeg = (this.gearAngleDeg + degPerSec * dt * runMult) % 360;

            const gear = this.container.querySelector('#hallGear');
            if (gear) gear.setAttribute('transform', `rotate(${this.gearAngleDeg.toFixed(1)} 76 74)`);

            // Tooth aligned with right-side Hall probe every 30° (360 / 12)
            const toothPhase = (this.gearAngleDeg % 30) / 30;
            const isHigh = toothPhase < 0.48 ? 1 : 0;

            const led = this.container.querySelector('#hallLed');
            if (led) led.setAttribute('fill', isHigh ? '#22c55e' : '#1e293b');

            if (isRunning) {
                this.pulseHistory.push(isHigh);
                if (this.pulseHistory.length > 52) this.pulseHistory.shift();
            }

            const waveEl = this.container.querySelector('#hallWavePath');
            if (waveEl) {
                let d = '';
                const x0 = 190;
                const dx = 3.35;
                for (let i = 0; i < this.pulseHistory.length; i++) {
                    const x = x0 + i * dx;
                    const y = this.pulseHistory[i] ? 44 : 102;
                    if (i === 0) {
                        d = `M${x.toFixed(1)},${y}`;
                    } else {
                        const prevY = this.pulseHistory[i - 1] ? 44 : 102;
                        if (prevY !== y) d += ` L${x.toFixed(1)},${prevY}`;
                        d += ` L${x.toFixed(1)},${y}`;
                    }
                }
                waveEl.setAttribute('d', d);
            }

            const freqEl = this.container.querySelector('#hallFreqText');
            if (freqEl) freqEl.textContent = `${fmtEn(freqHz, 0)} Hz (${fmtEn(rpm, 0)} RPM)`;
            return;
        }

        // mdot — Venturi Differential-Pressure Flowmeter
        const rMdot = readings.mdot;
        const mdot = rMdot ? rMdot.yMeas : cycle.m_dot;
        const rho0 = Math.max(0.1, cycle.rho0);
        const dP_kPa = (rMdot && rMdot.extras && Number.isFinite(rMdot.extras.dP_meas_kPa))
            ? rMdot.extras.dP_meas_kPa
            : (0.044 * mdot * mdot) / rho0;

        this.els.metricValue.textContent = `${fmtEn(dP_kPa, 2)} kPa`;
        this.els.metricValue.className = 'vis-metric-val mono val-cyan';

        const dpEl = this.container.querySelector('#venturiDpText');
        if (dpEl) dpEl.textContent = `${fmtEn(dP_kPa, 2)} kPa`;

        // Move Venturi airflow particles (accelerate through narrow throat x in [140..235])
        const dots = this.container.querySelectorAll('.v-dot');
        const baseVel = 0.25 + (mdot / 25) * 0.65;
        dots.forEach((dot, idx) => {
            if (isRunning) {
                const pos = this.venturiParticles[idx];
                const throatBoost = pos > 0.35 && pos < 0.68 ? 1.85 : 1.0;
                this.venturiParticles[idx] = (pos + baseVel * throatBoost * dt) % 1;
            }
            const x = 32 + this.venturiParticles[idx] * 316;
            dot.setAttribute('cx', x.toFixed(1));
        });

        // Update U-tube manometer liquid level difference proportional to ΔP
        const diffPx = Math.min(26, (dP_kPa / 30) * 26);
        const yLeft = 98 + diffPx * 0.7;
        const yRight = 98 - diffPx;
        const liq = this.container.querySelector('#manometerLiquid');
        if (liq) {
            liq.setAttribute('d', `M90,${yLeft.toFixed(1)} L90,126 Q90,138 104,138 L176,138 Q190,138 190,126 L190,${yRight.toFixed(1)}`);
        }
    }
}
