/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/svgEngine.js — Large Realistic 2D Turbojet Cross-Section with Curved Airfoil Blades & Clickable Stations
 *
 * Features:
 *   - Realistic curved, tapered airfoil rotor & stator blades with metallic light/shadow depth
 *   - Rotating nose spinner with helical rotation stripe proportional to live RPM
 *   - Tapered multi-stage axial compressor drum vs. curved backswept centrifugal impeller
 *   - Perforated combustion liner (Annular / Can-Annular / Can) with fuel injectors & multi-layer flame
 *   - High-camber 2-stage hot-section turbine blades & Convergent / C-D nozzle with exhaust plug
 *   - Thermal color-mapped airflow streamlines and clickable St. 3, St. 5, Thrust hotspots
 */

import { t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CY = 182; // Main engine centerline Y in 960×390 viewBox

/**
 * Map gas temperature (K) to an aerospace thermal color gradient:
 *   220 K -> Cool cyan-blue (#38bdf8)
 *   620 K -> Warm gold-yellow (#facc15)
 *  1050 K -> Hot orange (#f97316)
 *  1450 K -> Incandescent crimson-red (#ef4444)
 */
function tempToColor(tempK) {
    const stops = [
        { t: 220,  r: 56,  g: 189, b: 248 },
        { t: 450,  r: 96,  g: 215, b: 230 },
        { t: 620,  r: 250, g: 204, b: 21  },
        { t: 1050, r: 249, g: 115, b: 22  },
        { t: 1450, r: 239, g: 68,  b: 68  }
    ];

    if (tempK <= stops[0].t) return `rgb(${stops[0].r},${stops[0].g},${stops[0].b})`;
    const last = stops[stops.length - 1];
    if (tempK >= last.t) return `rgb(${last.r},${last.g},${last.b})`;

    for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        if (tempK >= a.t && tempK <= b.t) {
            const frac = (tempK - a.t) / (b.t - a.t);
            const r = Math.round(a.r + (b.r - a.r) * frac);
            const g = Math.round(a.g + (b.g - a.g) * frac);
            const bl = Math.round(a.b + (b.b - a.b) * frac);
            return `rgb(${r},${g},${bl})`;
        }
    }
    return '#38bdf8';
}

function interpolateStationTemp(x, cycle) {
    const anchors = [
        { x: 65,  T: cycle.T0 },
        { x: 195, T: cycle.T2 },
        { x: 405, T: cycle.T3 },
        { x: 585, T: cycle.T4 },
        { x: 690, T: cycle.T5 },
        { x: 825, T: cycle.T9 },
        { x: 940, T: Math.max(cycle.T0, cycle.T9 * 0.88) }
    ];

    if (x <= anchors[0].x) return anchors[0].T;
    const end = anchors[anchors.length - 1];
    if (x >= end.x) return end.T;

    for (let i = 0; i < anchors.length - 1; i++) {
        const a = anchors[i];
        const b = anchors[i + 1];
        if (x >= a.x && x <= b.x) {
            const frac = (x - a.x) / (b.x - a.x);
            return a.T + (b.T - a.T) * frac;
        }
    }
    return cycle.T0;
}

function computeStreamlineY(x, laneIdx, compressorType, nozzleType) {
    const laneSign = laneIdx < 2 ? -1 : 1;
    const laneWeight = (laneIdx === 0 || laneIdx === 3) ? 0.82 : 0.42;

    let outerR = 76;
    let innerR = 16;

    if (x < 200) {
        outerR = 84;
        innerR = x < 150 ? 6 : 20;
    } else if (x < 405) {
        const frac = (x - 200) / 205;
        if (compressorType === 'centrifugal') {
            outerR = 72 + 34 * Math.sin(frac * Math.PI);
            innerR = 24 + 14 * frac;
        } else {
            outerR = 82 - 18 * frac;
            innerR = 24 + 18 * frac;
        }
    } else if (x < 585) {
        outerR = 66;
        innerR = 26;
    } else if (x < 690) {
        const frac = (x - 585) / 105;
        outerR = 64 + 10 * frac;
        innerR = 28 - 4 * frac;
    } else if (x < 825) {
        const frac = (x - 690) / 135;
        innerR = Math.max(4, 24 * (1 - frac * 1.15));
        if (nozzleType === 'cd') {
            outerR = frac < 0.48
                ? 72 - 32 * (frac / 0.48)
                : 40 + 24 * ((frac - 0.48) / 0.52);
        } else {
            outerR = 72 - 28 * frac;
        }
    } else {
        const frac = Math.min(1, (x - 825) / 120);
        const exitR = nozzleType === 'cd' ? 60 : 40;
        outerR = exitR * (1 - 0.25 * frac);
        innerR = 4;
    }

    const r = innerR + (outerR - innerR) * laneWeight;
    return CY + laneSign * r;
}

/**
 * Generate a curved, tapered 3D-shaded airfoil blade SVG path.
 * @param {number} cx        Horizontal hub center
 * @param {number} yRoot     Root Y coordinate (near shaft/hub)
 * @param {number} yTip      Tip Y coordinate (near outer casing)
 * @param {number} rootHalfW Half-chord at root
 * @param {number} tipHalfW  Half-chord at tip (tapered narrower)
 * @param {number} camber    Curvature bow (+ curves right, - curves left)
 */
function buildAirfoilPath(cx, yRoot, yTip, rootHalfW, tipHalfW, camber) {
    const yMid = (yRoot + yTip) * 0.5;
    const xLRoot = cx - rootHalfW;
    const xRRoot = cx + rootHalfW;
    const xLTip = cx - tipHalfW + camber * 0.35;
    const xRTip = cx + tipHalfW + camber * 0.35;
    const ctrlL = cx - (rootHalfW + tipHalfW) * 0.45 + camber;
    const ctrlR = cx + (rootHalfW + tipHalfW) * 0.45 + camber * 0.65;

    return `M${xLRoot.toFixed(1)},${yRoot.toFixed(1)} ` +
           `Q${ctrlL.toFixed(1)},${yMid.toFixed(1)} ${xLTip.toFixed(1)},${yTip.toFixed(1)} ` +
           `Q${((xLTip + xRTip) / 2).toFixed(1)},${(yTip + (yTip < yRoot ? -2.2 : 2.2)).toFixed(1)} ${xRTip.toFixed(1)},${yTip.toFixed(1)} ` +
           `Q${ctrlR.toFixed(1)},${yMid.toFixed(1)} ${xRRoot.toFixed(1)},${yRoot.toFixed(1)} Z`;
}

export class TurbojetSVG {
    constructor(container, onSelectStation) {
        this.container = container;
        this.onSelectStation = onSelectStation;
        this.activeStation = 'st5';
        this.currentModules = {
            inlet: null,
            compressor: null,
            stages: null,
            igvAngle: null,
            combustor: null,
            nozzle: null,
            afterburner: null
        };
        this.shaftPhase = 0;
        this.particles = [];
        this.rotorGroups = [];
        this.flameEls = [];

        this._buildSVG();
        this._initParticles();
    }

    _buildSVG() {
        this.container.innerHTML = `
        <svg id="turbojetSvg" class="engine-svg" viewBox="0 0 960 390" role="img" aria-label="Interactive 2D Turbojet Engine Cross-Section">
            <defs>
                <!-- Metallic aerospace casing & hardware gradients -->
                <linearGradient id="casingMetal" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="#525b68"/>
                    <stop offset="28%" stop-color="#2c333e"/>
                    <stop offset="72%" stop-color="#1b2028"/>
                    <stop offset="100%" stop-color="#3a424f"/>
                </linearGradient>
                <linearGradient id="innerCavityGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#0b1017"/>
                    <stop offset="38%" stop-color="#121821"/>
                    <stop offset="56%" stop-color="#231410"/>
                    <stop offset="76%" stop-color="#1d120e"/>
                    <stop offset="100%" stop-color="#0c0f14"/>
                </linearGradient>
                <linearGradient id="shaftMetal" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="#e2e8f0"/>
                    <stop offset="30%" stop-color="#94a3b8"/>
                    <stop offset="65%" stop-color="#475569"/>
                    <stop offset="100%" stop-color="#1e293b"/>
                </linearGradient>
                <linearGradient id="drumMetal" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="#64748b"/>
                    <stop offset="45%" stop-color="#334155"/>
                    <stop offset="100%" stop-color="#1e293b"/>
                </linearGradient>
                <!-- Cold-section Titanium Rotor Blade (silver metallic highlight + shadow) -->
                <linearGradient id="compRotorBlade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#f1f5f9"/>
                    <stop offset="38%" stop-color="#94a3b8"/>
                    <stop offset="80%" stop-color="#475569"/>
                    <stop offset="100%" stop-color="#cbd5e1"/>
                </linearGradient>
                <!-- Cold-section Stator Vane (darker brushed steel) -->
                <linearGradient id="compStatorBlade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#64748b"/>
                    <stop offset="50%" stop-color="#334155"/>
                    <stop offset="100%" stop-color="#1e293b"/>
                </linearGradient>
                <!-- Hot-section Nickel-Superalloy Turbine Rotor Blade -->
                <linearGradient id="turbRotorBlade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#fde68a"/>
                    <stop offset="35%" stop-color="#f59e0b"/>
                    <stop offset="78%" stop-color="#92400e"/>
                    <stop offset="100%" stop-color="#fbbf24"/>
                </linearGradient>
                <!-- Hot-section Nozzle Guide Vane (NGV) -->
                <linearGradient id="turbNgvBlade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#9a3412"/>
                    <stop offset="55%" stop-color="#572011"/>
                    <stop offset="100%" stop-color="#3b160d"/>
                </linearGradient>
                <!-- Multi-layer combustion flame -->
                <linearGradient id="flameOuter" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#facc15" stop-opacity="0.92"/>
                    <stop offset="48%" stop-color="#f97316" stop-opacity="0.82"/>
                    <stop offset="100%" stop-color="#dc2626" stop-opacity="0.18"/>
                </linearGradient>
                <linearGradient id="flameCore" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#fef9c3" stop-opacity="0.96"/>
                    <stop offset="55%" stop-color="#fde047" stop-opacity="0.78"/>
                    <stop offset="100%" stop-color="#f97316" stop-opacity="0"/>
                </linearGradient>
                <linearGradient id="plumeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#fb923c" stop-opacity="0.82"/>
                    <stop offset="45%" stop-color="#f97316" stop-opacity="0.38"/>
                    <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
                </linearGradient>
                <linearGradient id="abFlameGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#60a5fa" stop-opacity="0.92"/>
                    <stop offset="28%" stop-color="#fef08a" stop-opacity="0.95"/>
                    <stop offset="68%" stop-color="#f97316" stop-opacity="0.85"/>
                    <stop offset="100%" stop-color="#ef4444" stop-opacity="0.25"/>
                </linearGradient>
                <linearGradient id="linerMetal" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="#524136"/>
                    <stop offset="50%" stop-color="#2c1d16"/>
                    <stop offset="100%" stop-color="#47362c"/>
                </linearGradient>
                <filter id="softGlow" x="-25%" y="-25%" width="150%" height="150%">
                    <feGaussianBlur stdDeviation="3.2" result="blur"/>
                    <feMerge>
                        <feMergeNode in="blur"/>
                        <feMergeNode in="SourceGraphic"/>
                    </feMerge>
                </filter>
                <clipPath id="spinnerClip">
                    <path d="M196,158 Q134,182 196,206 Z"/>
                </clipPath>
                <clipPath id="shaftClip">
                    <rect x="196" y="173" width="496" height="18" rx="3"/>
                </clipPath>
            </defs>

            <!-- Subtle Technical Station Reference Lines -->
            <g class="svg-grid" opacity="0.22" stroke="#64748b" stroke-width="0.75">
                <line x1="0" y1="${CY}" x2="960" y2="${CY}" stroke-dasharray="10 6" opacity="0.45"/>
                <line x1="75"  y1="26" x2="75"  y2="310" stroke-dasharray="3 4"/>
                <line x1="195" y1="26" x2="195" y2="310" stroke-dasharray="3 4"/>
                <line x1="405" y1="26" x2="405" y2="310" stroke-dasharray="3 4"/>
                <line x1="585" y1="26" x2="585" y2="310" stroke-dasharray="3 4"/>
                <line x1="690" y1="26" x2="690" y2="310" stroke-dasharray="3 4"/>
                <line x1="825" y1="26" x2="825" y2="310" stroke-dasharray="3 4"/>
            </g>

            <!-- Station Header Labels -->
            <g class="svg-station-labels" font-family="ui-monospace, Consolas, monospace" font-size="11" fill="#8b929e" text-anchor="middle">
                <text id="lblSvgSt0" x="75"  y="20">${t('svgSt0')}</text>
                <text id="lblSvgSt2" x="195" y="20">${t('svgSt2')}</text>
                <text id="lblSvgSt3" x="405" y="20">${t('svgSt3')}</text>
                <text id="lblSvgSt4" x="585" y="20">${t('svgSt4')}</text>
                <text id="lblSvgSt5" x="690" y="20">${t('svgSt5')}</text>
                <text id="lblSvgSt9" x="825" y="20">${t('svgSt9')}</text>
            </g>

            <!-- Exhaust Jet Plume Layer -->
            <g id="exhaustPlumeGroup"></g>

            <!-- Engine Internal Cavity -->
            <path id="engineCavityPath" d="" fill="url(#innerCavityGrad)" />

            <!-- Test-Cell Thrust Stand & Wheatstone Bridge Load Cell -->
            <g id="thrustStandGroup">
                <path d="M276,274 L298,324 L330,324 L314,270 Z" fill="#1c1f24" stroke="#3c424d" stroke-width="1.3"/>
                <path d="M565,264 L548,324 L580,324 L598,262 Z" fill="#1c1f24" stroke="#3c424d" stroke-width="1.3"/>
                <rect x="266" y="324" width="350" height="15" rx="3" fill="#2a2e36" stroke="#4b5563" stroke-width="1.2"/>
                <circle cx="298" cy="345" r="5" fill="#3c424d" stroke="#8b929e" stroke-width="1"/>
                <circle cx="441" cy="345" r="5" fill="#3c424d" stroke="#8b929e" stroke-width="1"/>
                <circle cx="584" cy="345" r="5" fill="#3c424d" stroke="#8b929e" stroke-width="1"/>
                <rect x="140" y="351" width="505" height="11" rx="2" fill="#14171c" stroke="#2a2e36" stroke-width="1.2"/>
                <!-- Fixed Anchor & Load Cell -->
                <rect x="155" y="314" width="26" height="37" rx="2" fill="#1c1f24" stroke="#4b5563" stroke-width="1.2"/>
                <rect x="181" y="328" width="85" height="7" fill="#94a3b8"/>
                <rect x="200" y="320" width="46" height="23" rx="3" fill="#111820" stroke="#38bdf8" stroke-width="1.4"/>
                <path d="M208,331.5 L214,326 L220,337 L226,326 L232,337 L238,331.5" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
                <text id="lblSvgStand" x="415" y="378" font-family="ui-monospace, Consolas, monospace" font-size="10" fill="#6f7785" text-anchor="middle">
                    ${t('svgStand')}
                </text>
            </g>

            <!-- Modular Engine Hardware Groups -->
            <g id="inletGroup"></g>
            <g id="compressorGroup"></g>
            <g id="combustorGroup"></g>
            <g id="turbineGroup"></g>
            <g id="afterburnerGroup"></g>
            <g id="nozzleGroup"></g>

            <!-- Central Spool Shaft, Rotating Nose Spinner & Exhaust Tailcone Plug -->
            <g id="shaftGroup">
                <!-- Main Shaft -->
                <rect x="196" y="172" width="496" height="20" rx="4" fill="url(#shaftMetal)" stroke="#475569" stroke-width="1"/>
                <g id="shaftStripes" clip-path="url(#shaftClip)" stroke="#f8fafc" stroke-width="2.2" opacity="0.48"></g>

                <!-- Nose Cone Spinner with Rotating Helical Spiral -->
                <path d="M196,158 Q134,182 196,206 Z" fill="url(#shaftMetal)" stroke="#64748b" stroke-width="1.2"/>
                <g id="spinnerSpiralGroup" clip-path="url(#spinnerClip)">
                    <path id="spinnerSpiralPath" d="" fill="none" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round" opacity="0.82"/>
                </g>
                <!-- Spinner base flange -->
                <line x1="196" y1="158" x2="196" y2="206" stroke="#334155" stroke-width="2"/>

                <!-- Exhaust Tailcone Plug -->
                <path d="M690,159 Q738,166 782,182 Q738,198 690,205 Z" fill="url(#drumMetal)" stroke="#64748b" stroke-width="1.2"/>
            </g>

            <!-- Outer Structural Casing Shell -->
            <path id="casingUpperPath" d="" fill="url(#casingMetal)" stroke="#64748b" stroke-width="1.4"/>
            <path id="casingLowerPath" d="" fill="url(#casingMetal)" stroke="#64748b" stroke-width="1.4"/>

            <!-- Animated Airflow Streamline Particles -->
            <g id="airflowParticlesGroup"></g>

            <!-- Component Labels -->
            <g class="svg-module-captions" font-family="system-ui, sans-serif" font-size="10.5" font-weight="600" fill="#8b929e" text-anchor="middle">
                <text id="inletCaption" x="150" y="302">${t('svgInlet')}</text>
                <text id="compCaption"  x="302" y="302">${t('svgAxialComp')}</text>
                <text id="combCaption"  x="495" y="302">${t('svgAnnularComb')}</text>
                <text id="turbCaption"  x="638" y="302">${t('svgTurbine')}</text>
                <text id="nozzCaption"  x="758" y="302">${t('svgConvNozz')}</text>
            </g>

            <!-- Clickable Sensor Station Markers -->
            <g id="stationMarkersGroup">
                <!-- Station 3: Compressor Exit Pressure P3 -->
                <g class="station-marker" data-station="st3" tabindex="0" role="button" aria-label="Select Station 3 Compressor Exit Pressure sensor">
                    <line x1="405" y1="60" x2="405" y2="112" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="3 2"/>
                    <circle class="marker-pulse" cx="405" cy="112" r="11" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
                    <circle class="marker-dot" cx="405" cy="112" r="5.5" fill="#38bdf8" stroke="#090b0d" stroke-width="1.6"/>
                    <rect class="marker-pill" x="351" y="34" width="108" height="25" rx="6"/>
                    <text id="markTextSt3" class="marker-text" x="405" y="50" text-anchor="middle">${t('svgMarkSt3')}</text>
                </g>

                <!-- Station 5: Exhaust Gas Temperature T5 (EGT) -->
                <g class="station-marker" data-station="st5" tabindex="0" role="button" aria-label="Select Station 5 Exhaust Gas Temperature sensor">
                    <line x1="690" y1="60" x2="690" y2="110" stroke="#f97316" stroke-width="1.5" stroke-dasharray="3 2"/>
                    <circle class="marker-pulse" cx="690" cy="110" r="11" fill="none" stroke="#f97316" stroke-width="1.5"/>
                    <circle class="marker-dot" cx="690" cy="110" r="5.5" fill="#f97316" stroke="#090b0d" stroke-width="1.6"/>
                    <rect class="marker-pill" x="630" y="34" width="120" height="25" rx="6"/>
                    <text id="markTextSt5" class="marker-text" x="690" y="50" text-anchor="middle">${t('svgMarkSt5')}</text>
                </g>

                <!-- Thrust Stand: Strain Gauge Force F -->
                <g class="station-marker" data-station="thrust" tabindex="0" role="button" aria-label="Select Thrust Stand Strain Gauge sensor">
                    <circle class="marker-pulse" cx="223" cy="331.5" r="13" fill="none" stroke="#22c55e" stroke-width="1.5"/>
                    <circle class="marker-dot" cx="223" cy="331.5" r="5" fill="#22c55e" stroke="#090b0d" stroke-width="1.6"/>
                    <rect class="marker-pill" x="28" y="319" width="114" height="25" rx="6"/>
                    <line x1="142" y1="331.5" x2="200" y2="331.5" stroke="#22c55e" stroke-width="1.5" stroke-dasharray="3 2"/>
                    <text id="markTextThrust" class="marker-text" x="85" y="335.5" text-anchor="middle">${t('svgMarkThrust')}</text>
                </g>
            </g>
        </svg>`;

        this.svg = this.container.querySelector('#turbojetSvg');
        this.els = {
            cavity: this.svg.querySelector('#engineCavityPath'),
            casingUpper: this.svg.querySelector('#casingUpperPath'),
            casingLower: this.svg.querySelector('#casingLowerPath'),
            inlet: this.svg.querySelector('#inletGroup'),
            compressor: this.svg.querySelector('#compressorGroup'),
            combustor: this.svg.querySelector('#combustorGroup'),
            turbine: this.svg.querySelector('#turbineGroup'),
            afterburner: this.svg.querySelector('#afterburnerGroup'),
            nozzle: this.svg.querySelector('#nozzleGroup'),
            plume: this.svg.querySelector('#exhaustPlumeGroup'),
            shaftStripes: this.svg.querySelector('#shaftStripes'),
            spinnerSpiral: this.svg.querySelector('#spinnerSpiralPath'),
            particles: this.svg.querySelector('#airflowParticlesGroup'),
            compCaption: this.svg.querySelector('#compCaption'),
            combCaption: this.svg.querySelector('#combCaption'),
            nozzCaption: this.svg.querySelector('#nozzCaption')
        };

        this.stripeNodes = [];
        for (let i = 0; i < 16; i++) {
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('y1', '173');
            line.setAttribute('y2', '191');
            this.els.shaftStripes.appendChild(line);
            this.stripeNodes.push(line);
        }

        const markers = this.svg.querySelectorAll('.station-marker');
        markers.forEach((marker) => {
            const stationId = marker.getAttribute('data-station');
            const handleActivate = () => {
                this.setActiveStation(stationId);
                if (typeof this.onSelectStation === 'function') {
                    this.onSelectStation(stationId);
                }
            };
            marker.addEventListener('click', handleActivate);
            marker.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleActivate();
                }
            });
        });

        this.setActiveStation(this.activeStation);
    }

    _initParticles() {
        const count = 34;
        this.particles = [];
        this.els.particles.innerHTML = '';

        for (let i = 0; i < count; i++) {
            const lane = i % 4;
            const x = 18 + (i / count) * 920;
            const arrow = document.createElementNS(SVG_NS, 'path');
            arrow.setAttribute('d', 'M-8,-2.8 L5,0 L-8,2.8 L-5,0 Z');
            arrow.setAttribute('opacity', '0.88');
            this.els.particles.appendChild(arrow);
            this.particles.push({ x, lane, el: arrow });
        }
    }

    setActiveStation(stationId) {
        this.activeStation = stationId;
        const markers = this.svg.querySelectorAll('.station-marker');
        markers.forEach((m) => {
            m.classList.toggle('is-active', m.getAttribute('data-station') === stationId);
        });
    }

    /**
     * Refresh all SVG labels live when language switches without resetting animation phase.
     */
    updateLanguage() {
        if (!this.svg) return;
        const map = {
            '#lblSvgSt0': 'svgSt0',
            '#lblSvgSt2': 'svgSt2',
            '#lblSvgSt3': 'svgSt3',
            '#lblSvgSt4': 'svgSt4',
            '#lblSvgSt5': 'svgSt5',
            '#lblSvgSt9': 'svgSt9',
            '#lblSvgStand': 'svgStand',
            '#inletCaption': 'svgInlet',
            '#turbCaption': 'svgTurbine',
            '#markTextSt3': 'svgMarkSt3',
            '#markTextSt5': 'svgMarkSt5',
            '#markTextThrust': 'svgMarkThrust'
        };
        for (const [sel, key] of Object.entries(map)) {
            const el = this.svg.querySelector(sel);
            if (el) el.textContent = t(key);
        }
        const { inlet, compressor, stages, combustor, nozzle, afterburner } = this.currentModules;
        if (inlet) {
            const inletCap = this.svg.querySelector('#inletCaption');
            if (inletCap) inletCap.textContent = inlet === 'spike' ? t('svgSpikeInlet') : t('svgInlet');
        }
        if (compressor) {
            this.els.compCaption.textContent = compressor === 'centrifugal'
                ? t('svgCentComp')
                : t('svgAxialStagesFmt', { n: stages || 5 });
        }
        if (combustor) {
            this.els.combCaption.textContent =
                combustor === 'can' ? t('svgCanComb') : combustor === 'can-annular' ? t('svgCanAnnComb') : t('svgAnnularComb');
        }
        if (nozzle) {
            this.els.nozzCaption.textContent = afterburner
                ? t('svgAfterburner')
                : nozzle === 'cd' ? t('svgCdNozz') : t('svgConvNozz');
            const throatEl = this.svg.querySelector('#lblSvgThroat');
            if (throatEl) throatEl.textContent = t('svgThroat');
        }
    }

    /**
     * Rebuild realistic modular engine geometry whenever inlet, compressor, stages, IGV, combustor, nozzle, or afterburner changes.
     */
    _rebuildGeometry(inlet, compressor, stages, igvAngle, combustor, nozzle, afterburner) {
        this.currentModules = { inlet, compressor, stages, igvAngle, combustor, nozzle, afterburner };

        const isSpike = inlet === 'spike';
        const isCentrifugal = compressor === 'centrifugal';
        const isCD = nozzle === 'cd';
        const stgCount = Math.max(3, Math.min(9, Math.round(stages || 5)));
        const igvDeg = Number(igvAngle) || 0;

        // Nozzle upper/lower outer casing contour
        const nozzUpper = isCD
            ? 'L756,128 L832,104 L832,116 L756,140 L690,114'
            : 'L810,132 L810,144 L690,114';
        const nozzLower = isCD
            ? 'L756,236 L832,260 L832,248 L756,224 L690,250'
            : 'L810,232 L810,220 L690,250';

        // Cavity fill path
        const cavityTop = isCentrifugal
            ? `M114,96 L196,96 Q304,54 405,108 L585,108 L690,104 ${isCD ? 'L756,134 L832,110' : 'L810,138'}`
            : `M114,96 L196,96 L405,114 L585,110 L690,104 ${isCD ? 'L756,134 L832,110' : 'L810,138'}`;
        const cavityBot = isCentrifugal
            ? `${isCD ? 'L832,254 L756,230' : 'L810,226'} L690,260 L585,256 L405,256 Q304,310 196,268 L114,268 Z`
            : `${isCD ? 'L832,254 L756,230' : 'L810,226'} L690,260 L585,254 L405,250 L196,268 L114,268 Z`;
        this.els.cavity.setAttribute('d', `${cavityTop} ${cavityBot}`);

        // Outer structural casing upper & lower walls
        const upperOuter = isCentrifugal
            ? `M110,84 L196,84 Q304,42 405,96 L585,96 L690,94 ${nozzUpper} L585,108 L405,108 Q304,56 196,98 L110,98 Z`
            : `M110,84 L196,84 L405,102 L585,98 L690,94 ${nozzUpper} L585,110 L405,114 L196,98 L110,98 Z`;

        const lowerOuter = isCentrifugal
            ? `M110,280 L196,280 Q304,322 405,268 L585,268 L690,270 ${nozzLower} L585,256 L405,256 Q304,308 196,266 L110,266 Z`
            : `M110,280 L196,280 L405,262 L585,266 L690,270 ${nozzLower} L585,254 L405,250 L196,266 L110,266 Z`;

        this.els.casingUpper.setAttribute('d', upperOuter);
        this.els.casingLower.setAttribute('d', lowerOuter);

        // Inlet aerodynamic bellmouth lip + optional Supersonic Shock Spike + IGV Guide Vane
        const inletCap = this.svg.querySelector('#inletCaption');
        if (inletCap) inletCap.textContent = isSpike ? t('svgSpikeInlet') : t('svgInlet');

        const spikeSvg = isSpike ? `
            <!-- Protruding Supersonic Shock Cone (Inlet Spike) -->
            <path d="M148,162 L62,182 L148,202 Z" fill="url(#shaftMetal)" stroke="#cbd5e1" stroke-width="1.2"/>
            <!-- Oblique Shock Waves -->
            <line x1="62" y1="182" x2="112" y2="86" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="5 3" opacity="0.72"/>
            <line x1="62" y1="182" x2="112" y2="278" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="5 3" opacity="0.72"/>
        ` : '';

        const igvShift = igvDeg * 0.45;
        this.els.inlet.innerHTML = `
            <path d="M110,84 Q92,91 110,98 Z" fill="#64748b" stroke="#94a3b8" stroke-width="1"/>
            <path d="M110,266 Q92,273 110,280 Z" fill="#64748b" stroke="#94a3b8" stroke-width="1"/>
            <!-- Adjustable Inlet Guide Vane (IGV) tilted by igvAngle -->
            <path d="M${(168 - igvShift).toFixed(1)},98 L${(176 - igvShift).toFixed(1)},98 L${(182 + igvShift).toFixed(1)},162 L${(174 + igvShift).toFixed(1)},162 Z" fill="url(#compStatorBlade)" stroke="#94a3b8" stroke-width="0.6" opacity="0.82"/>
            <path d="M${(168 - igvShift).toFixed(1)},266 L${(176 - igvShift).toFixed(1)},266 L${(182 + igvShift).toFixed(1)},202 L${(174 + igvShift).toFixed(1)},202 Z" fill="url(#compStatorBlade)" stroke="#94a3b8" stroke-width="0.6" opacity="0.82"/>
            ${spikeSvg}
        `;

        // ---------------------------------------------------------------------
        // COMPRESSOR: Tapered Multi-Stage Axial Airfoil Blades vs Centrifugal Impeller
        // ---------------------------------------------------------------------
        if (isCentrifugal) {
            this.els.compCaption.textContent = t('svgCentComp');
            this.els.compressor.innerHTML = `
                <!-- Radial Impeller Backplate & Shroud -->
                <path d="M214,162 Q278,158 318,74 L336,74 L336,162 Z" fill="url(#drumMetal)" stroke="#64748b" stroke-width="1.2"/>
                <path d="M214,202 Q278,206 318,290 L336,290 L336,202 Z" fill="url(#drumMetal)" stroke="#64748b" stroke-width="1.2"/>
                <!-- Diffuser Guide Vanes -->
                <path d="M348,84 Q370,80 392,96 L390,104 Q368,92 346,94 Z" fill="url(#compStatorBlade)" stroke="#64748b" stroke-width="0.8"/>
                <path d="M348,280 Q370,284 392,268 L390,260 Q368,272 346,270 Z" fill="url(#compStatorBlade)" stroke="#64748b" stroke-width="0.8"/>
                <!-- Curved Backswept Radial Impeller Airfoil Vanes (Animated) -->
                <g class="rotor-stage" data-stage="0">
                    <path d="M226,160 Q268,144 304,80 L314,83 Q278,150 236,164 Z" fill="url(#compRotorBlade)" stroke="#e2e8f0" stroke-width="0.7"/>
                    <path d="M248,160 Q282,146 314,98 L322,102 Q290,152 256,164 Z" fill="url(#compRotorBlade)" stroke="#cbd5e1" stroke-width="0.6"/>
                    <path d="M226,204 Q268,220 304,284 L314,281 Q278,214 236,200 Z" fill="url(#compRotorBlade)" stroke="#e2e8f0" stroke-width="0.7"/>
                    <path d="M248,204 Q282,218 314,266 L322,262 Q290,212 256,200 Z" fill="url(#compRotorBlade)" stroke="#cbd5e1" stroke-width="0.6"/>
                </g>
            `;
        } else {
            this.els.compCaption.textContent = t('svgAxialStagesFmt', { n: stgCount });
            // Tapered inner compressor rotor drum (rises smoothly from r=24 to r=42)
            let compSvg = `
                <path d="M204,158 L396,142 L396,172 L204,172 Z" fill="url(#drumMetal)" stroke="#475569" stroke-width="1"/>
                <path d="M204,206 L396,222 L396,192 L204,192 Z" fill="url(#drumMetal)" stroke="#475569" stroke-width="1"/>
            `;

            // Dynamic 3..9 Axial Stages: Curved tapered airfoil Rotor blades + IGV-angled Stator vanes
            const xStart = 216;
            const xEnd = 390;
            const stageSpacing = (xEnd - xStart) / Math.max(1, stgCount - 0.5);
            const chordScale = Math.min(1.0, 5.2 / stgCount);
            const statorCamber = -3.8 + igvDeg * 0.32;

            for (let s = 0; s < stgCount; s++) {
                const frac = stgCount > 1 ? s / (stgCount - 1) : 0;
                const xR = xStart + s * stageSpacing;
                const xS = xR + stageSpacing * 0.52;

                const yOuterTop = 100 + frac * 14;
                const yInnerTop = 157 - frac * 15;
                const yOuterBot = 264 - frac * 14;
                const yInnerBot = 207 + frac * 15;

                const rRootW = (6.0 - frac * 1.3) * chordScale;
                const rTipW = (3.1 - frac * 0.6) * chordScale;
                const rCamber = (5.4 - frac * 1.1) * chordScale;

                const upperRotor = buildAirfoilPath(xR, yInnerTop, yOuterTop + 2, rRootW, rTipW, rCamber);
                const lowerRotor = buildAirfoilPath(xR, yInnerBot, yOuterBot - 2, rRootW, rTipW, rCamber);

                const hiUpper = `M${(xR - rRootW + 0.8).toFixed(1)},${yInnerTop.toFixed(1)} Q${(xR - rRootW * 0.6 + rCamber).toFixed(1)},${((yInnerTop + yOuterTop) / 2).toFixed(1)} ${(xR - rTipW + rCamber * 0.35).toFixed(1)},${(yOuterTop + 3).toFixed(1)}`;
                const hiLower = `M${(xR - rRootW + 0.8).toFixed(1)},${yInnerBot.toFixed(1)} Q${(xR - rRootW * 0.6 + rCamber).toFixed(1)},${((yInnerBot + yOuterBot) / 2).toFixed(1)} ${(xR - rTipW + rCamber * 0.35).toFixed(1)},${(yOuterBot - 3).toFixed(1)}`;

                compSvg += `
                    <g class="rotor-stage" data-stage="${s}">
                        <path d="${upperRotor}" fill="url(#compRotorBlade)" stroke="#cbd5e1" stroke-width="0.6"/>
                        <path d="${hiUpper}" fill="none" stroke="#ffffff" stroke-width="0.75" opacity="0.55"/>
                        <path d="${lowerRotor}" fill="url(#compRotorBlade)" stroke="#cbd5e1" stroke-width="0.6"/>
                        <path d="${hiLower}" fill="none" stroke="#ffffff" stroke-width="0.75" opacity="0.55"/>
                    </g>
                `;

                if (s < stgCount - 1) {
                    const sRootW = (4.4 - frac * 0.7) * chordScale;
                    const sTipW = (2.5 - frac * 0.4) * chordScale;
                    const upperStator = buildAirfoilPath(xS, yOuterTop, yInnerTop - 3, sRootW, sTipW, statorCamber);
                    const lowerStator = buildAirfoilPath(xS, yOuterBot, yInnerBot + 3, sRootW, sTipW, statorCamber);
                    compSvg += `
                        <path d="${upperStator}" fill="url(#compStatorBlade)" stroke="#64748b" stroke-width="0.55"/>
                        <path d="${lowerStator}" fill="url(#compStatorBlade)" stroke="#64748b" stroke-width="0.55"/>
                    `;
                }
            }
            this.els.compressor.innerHTML = compSvg;
        }

        // ---------------------------------------------------------------------
        // COMBUSTOR: Perforated Flame Liner + Fuel Swirl Injectors + Layered Flame
        // ---------------------------------------------------------------------
        const buildDilutionHoles = (yTop, yBot) => {
            let holes = '';
            for (let i = 0; i < 6; i++) {
                const hx = 436 + i * 24;
                holes += `<circle cx="${hx}" cy="${yTop}" r="2.2" fill="#090b0d" stroke="#78350f" stroke-width="0.6"/>`;
                holes += `<circle cx="${hx}" cy="${yBot}" r="2.2" fill="#090b0d" stroke="#78350f" stroke-width="0.6"/>`;
            }
            return holes;
        };

        const fuelInjectors = `
            <path d="M408,132 L426,136 L408,140 Z" fill="#94a3b8" stroke="#475569" stroke-width="0.7"/>
            <path d="M408,224 L426,228 L408,232 Z" fill="#94a3b8" stroke="#475569" stroke-width="0.7"/>
        `;

        if (combustor === 'can') {
            this.els.combCaption.textContent = t('svgCanComb');
            this.els.combustor.innerHTML = `
                <rect x="422" y="118" width="148" height="36" rx="16" fill="url(#linerMetal)" stroke="#b45309" stroke-width="1.5"/>
                <rect x="422" y="210" width="148" height="36" rx="16" fill="url(#linerMetal)" stroke="#b45309" stroke-width="1.5"/>
                ${fuelInjectors}
                <ellipse class="comb-flame" cx="492" cy="136" rx="54" ry="12" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="474" cy="136" rx="28" ry="6" fill="url(#flameCore)"/>
                <ellipse class="comb-flame" cx="492" cy="228" rx="54" ry="12" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="474" cy="228" rx="28" ry="6" fill="url(#flameCore)"/>
                ${buildDilutionHoles(123, 149)}
                ${buildDilutionHoles(215, 241)}
            `;
        } else if (combustor === 'can-annular') {
            this.els.combCaption.textContent = t('svgCanAnnComb');
            this.els.combustor.innerHTML = `
                <line x1="414" y1="114" x2="576" y2="114" stroke="#78350f" stroke-width="1.4" stroke-dasharray="6 4"/>
                <line x1="414" y1="250" x2="576" y2="250" stroke="#78350f" stroke-width="1.4" stroke-dasharray="6 4"/>
                <rect x="424" y="120" width="144" height="33" rx="11" fill="url(#linerMetal)" stroke="#d97706" stroke-width="1.3" stroke-dasharray="9 3"/>
                <rect x="424" y="211" width="144" height="33" rx="11" fill="url(#linerMetal)" stroke="#d97706" stroke-width="1.3" stroke-dasharray="9 3"/>
                ${fuelInjectors}
                <ellipse class="comb-flame" cx="495" cy="136.5" rx="58" ry="12" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="475" cy="136.5" rx="30" ry="6" fill="url(#flameCore)"/>
                <ellipse class="comb-flame" cx="495" cy="227.5" rx="58" ry="12" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="475" cy="227.5" rx="30" ry="6" fill="url(#flameCore)"/>
                ${buildDilutionHoles(125, 148)}
                ${buildDilutionHoles(216, 239)}
            `;
        } else {
            this.els.combCaption.textContent = t('svgAnnularComb');
            this.els.combustor.innerHTML = `
                <path d="M420,116 Q496,112 574,118 L574,154 Q496,158 420,152 Z" fill="url(#linerMetal)" stroke="#ea580c" stroke-width="1.2"/>
                <path d="M420,212 Q496,206 574,210 L574,246 Q496,252 420,248 Z" fill="url(#linerMetal)" stroke="#ea580c" stroke-width="1.2"/>
                ${fuelInjectors}
                <ellipse class="comb-flame" cx="498" cy="135" rx="64" ry="14" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="476" cy="135" rx="34" ry="7" fill="url(#flameCore)"/>
                <ellipse class="comb-flame" cx="498" cy="229" rx="64" ry="14" fill="url(#flameOuter)" filter="url(#softGlow)"/>
                <ellipse class="comb-flame-core" cx="476" cy="229" rx="34" ry="7" fill="url(#flameCore)"/>
                ${buildDilutionHoles(121, 149)}
                ${buildDilutionHoles(215, 243)}
            `;
        }

        // ---------------------------------------------------------------------
        // TURBINE: 2-Stage High-Camber Curved Airfoil NGV + Hot Rotor Blades
        // ---------------------------------------------------------------------
        let turbSvg = `
            <!-- Turbine rotor hub discs -->
            <rect x="614" y="154" width="18" height="56" rx="3" fill="url(#drumMetal)" stroke="#475569" stroke-width="1"/>
            <rect x="658" y="156" width="18" height="52" rx="3" fill="url(#drumMetal)" stroke="#475569" stroke-width="1"/>
        `;

        // Stage 1 & 2 NGVs + Rotors
        const turbStages = [
            { xNgv: 598, xRot: 623, yOutTop: 110, yInTop: 155, yOutBot: 254, yInBot: 209, stg: 5 },
            { xNgv: 642, xRot: 667, yOutTop: 106, yInTop: 157, yOutBot: 258, yInBot: 207, stg: 6 }
        ];
        for (const ts of turbStages) {
            const ngvTop = buildAirfoilPath(ts.xNgv, ts.yOutTop, ts.yInTop - 2, 5.2, 3.4, -5.2);
            const ngvBot = buildAirfoilPath(ts.xNgv, ts.yOutBot, ts.yInBot + 2, 5.2, 3.4, -5.2);
            const rotTop = buildAirfoilPath(ts.xRot, ts.yInTop, ts.yOutTop + 2, 6.8, 4.0, 6.4);
            const rotBot = buildAirfoilPath(ts.xRot, ts.yInBot, ts.yOutBot - 2, 6.8, 4.0, 6.4);
            turbSvg += `
                <path d="${ngvTop}" fill="url(#turbNgvBlade)" stroke="#fdba74" stroke-width="0.65"/>
                <path d="${ngvBot}" fill="url(#turbNgvBlade)" stroke="#fdba74" stroke-width="0.65"/>
                <g class="rotor-stage" data-stage="${ts.stg}">
                    <path d="${rotTop}" fill="url(#turbRotorBlade)" stroke="#fef08a" stroke-width="0.75"/>
                    <path d="${rotBot}" fill="url(#turbRotorBlade)" stroke="#fef08a" stroke-width="0.75"/>
                </g>
            `;
        }
        this.els.turbine.innerHTML = turbSvg;

        // ---------------------------------------------------------------------
        // AFTERBURNER (REHEAT): V-Gutter Flameholders & Intense Blue-Orange Tailpipe Flame
        // ---------------------------------------------------------------------
        if (afterburner) {
            this.els.afterburner.innerHTML = `
                <!-- V-gutter flameholder rings -->
                <path d="M704,136 L714,144 L704,152" fill="none" stroke="#94a3b8" stroke-width="2"/>
                <path d="M704,212 L714,220 L704,228" fill="none" stroke="#94a3b8" stroke-width="2"/>
                <!-- Intense reheat flame inside tailpipe -->
                <path class="ab-flame" d="M712,136 Q764,142 820,152 L820,212 Q764,222 712,228 Z" fill="url(#abFlameGrad)" filter="url(#softGlow)" opacity="0.92"/>
            `;
        } else {
            this.els.afterburner.innerHTML = '';
        }

        // ---------------------------------------------------------------------
        // NOZZLE: Convergent vs. Convergent-Divergent (C-D) Throat Marker
        // ---------------------------------------------------------------------
        if (isCD) {
            this.els.nozzCaption.textContent = afterburner ? t('svgAfterburner') : t('svgCdNozz');
            this.els.nozzle.innerHTML = `
                <line x1="756" y1="138" x2="756" y2="226" stroke="#f59e0b" stroke-width="1.1" stroke-dasharray="4 3" opacity="0.7"/>
                <text id="lblSvgThroat" x="756" y="92" font-family="ui-monospace, Consolas, monospace" font-size="10" fill="#f59e0b" text-anchor="middle">${t('svgThroat')}</text>
            `;
        } else {
            this.els.nozzCaption.textContent = afterburner ? t('svgAfterburner') : t('svgConvNozz');
            this.els.nozzle.innerHTML = '';
        }

        this.rotorGroups = Array.from(this.svg.querySelectorAll('.rotor-stage'));
        this.flameEls = Array.from(this.svg.querySelectorAll('.comb-flame'));
        this.flameCores = Array.from(this.svg.querySelectorAll('.comb-flame-core'));
    }

    /**
     * Advance visual animation by dt seconds using live engine state.
     */
    update(cycle, dt, isRunning = true) {
        const { inlet, compressor, stages, igvAngle, combustor, nozzle, afterburner } = cycle.inputs;
        if (
            this.currentModules.inlet !== inlet ||
            this.currentModules.compressor !== compressor ||
            this.currentModules.stages !== stages ||
            this.currentModules.igvAngle !== igvAngle ||
            this.currentModules.combustor !== combustor ||
            this.currentModules.nozzle !== nozzle ||
            this.currentModules.afterburner !== afterburner
        ) {
            this._rebuildGeometry(inlet, compressor, stages, igvAngle, combustor, nozzle, afterburner);
        }

        const runMult = isRunning ? 1 : 0;

        // 1. Shaft helical stripes & nose spinner rotation proportional to live RPM
        const rpmScale = (cycle.rpm / 60) * 0.24;
        this.shaftPhase = (this.shaftPhase + rpmScale * dt * runMult) % 32;

        this.stripeNodes.forEach((line, idx) => {
            const baseX = 196 + idx * 32 + this.shaftPhase;
            const wrappedX = 196 + ((baseX - 196) % 496);
            line.setAttribute('x1', (wrappedX - 7).toFixed(1));
            line.setAttribute('x2', (wrappedX + 7).toFixed(1));
        });

        // Rotating nose spinner spiral stripe
        const spinY = 160 + ((this.shaftPhase / 32) * 44);
        const spinY2 = 160 + (((this.shaftPhase + 16) % 32) / 32) * 44;
        this.els.spinnerSpiral.setAttribute(
            'd',
            `M142,182 Q168,${spinY.toFixed(1)} 195,${(spinY - 6).toFixed(1)} M150,182 Q174,${spinY2.toFixed(1)} 195,${(spinY2 + 6).toFixed(1)}`
        );

        // Smooth perspective shimmer & slight axial/radial blade sweep proportional to RPM
        const angleBase = (this.shaftPhase / 32) * Math.PI * 2;
        this.rotorGroups.forEach((grp, idx) => {
            const wave = Math.sin(angleBase + idx * 1.15);
            const dy = wave * 1.6;
            const op = 0.80 + 0.20 * Math.abs(wave);
            grp.setAttribute('transform', `translate(0,${dy.toFixed(2)})`);
            grp.setAttribute('opacity', op.toFixed(2));
        });

        // 2. Combustor multi-layer flame shimmer proportional to fuel-air ratio f
        const fuelNorm = Math.min(1, Math.max(0, (cycle.f - 0.015) / 0.010));
        const flicker = isRunning ? 0.93 + 0.07 * Math.sin(performance.now() * 0.028) : 1.0;
        const scale = (0.80 + 0.25 * fuelNorm) * flicker;
        const baseRy = combustor === 'annular' ? 14 : 12;
        this.flameEls.forEach((el) => {
            el.setAttribute('opacity', Math.min(1, 0.58 + 0.42 * fuelNorm * flicker).toFixed(2));
            el.setAttribute('ry', (baseRy * scale).toFixed(1));
        });
        this.flameCores.forEach((el) => {
            el.setAttribute('opacity', Math.min(1, 0.50 + 0.50 * fuelNorm * flicker).toFixed(2));
            el.setAttribute('ry', ((baseRy * 0.48) * scale).toFixed(1));
        });

        // 3. Exhaust Plume & Mach Shock Diamonds (intensified with Afterburner)
        const exitX = nozzle === 'cd' ? 832 : 810;
        const exitHalfH = nozzle === 'cd' ? 66 : 40;
        const velNorm = Math.min(1.45, Math.max(0.28, cycle.V9 / 750));
        const abBoost = afterburner ? 1.25 : 1.0;
        const plumeLen = Math.min(148, (64 + 58 * velNorm) * abBoost) + (isRunning ? 4 * Math.sin(angleBase) : 0);
        const showDiamonds = afterburner || cycle.isChoked || cycle.M9 > 1.02;

        let diamondsSvg = '';
        if (showDiamonds) {
            const dCount = afterburner ? 4 : cycle.M9 > 1.05 ? 3 : 2;
            for (let i = 0; i < dCount; i++) {
                const dx = exitX + 18 + i * 28;
                const dh = Math.max(7, (exitHalfH * (afterburner ? 0.50 : 0.40)) * (1 - i * 0.19));
                const dColor = afterburner && i % 2 === 0 ? '#bae6fd' : '#fef08a';
                diamondsSvg += `
                    <polygon points="${dx - 11},${CY} ${dx},${CY - dh} ${dx + 11},${CY} ${dx},${CY + dh}"
                             fill="${dColor}" opacity="${(afterburner ? 0.78 - i * 0.12 : 0.55 - i * 0.14).toFixed(2)}"/>
                `;
            }
        }

        const plumeFill = afterburner ? 'url(#abFlameGrad)' : 'url(#plumeGrad)';
        this.els.plume.innerHTML = `
            <path d="M${exitX},${CY - exitHalfH} Q${exitX + plumeLen * 0.55},${CY - exitHalfH * 0.62} ${exitX + plumeLen},${CY}
                     Q${exitX + plumeLen * 0.55},${CY + exitHalfH * 0.62} ${exitX},${CY + exitHalfH} Z"
                  fill="${plumeFill}"/>
            ${diamondsSvg}
        `;

        // 4. Advance Airflow Streamline Particles
        const baseSpeed = 150 + 235 * (cycle.inputs.throttle / 100);
        for (const p of this.particles) {
            if (isRunning) {
                const localBoost = p.x > 690 ? 1.55 : p.x > 405 ? 1.15 : 0.9;
                p.x += baseSpeed * localBoost * dt;
                if (p.x > 945) p.x = 18 + (p.x - 945);
            }
            const y = computeStreamlineY(p.x, p.lane, compressor, nozzle);
            const localT = interpolateStationTemp(p.x, cycle);
            p.el.setAttribute('transform', `translate(${p.x.toFixed(1)},${y.toFixed(1)})`);
            p.el.setAttribute('fill', tempToColor(localT));
        }
    }
}
