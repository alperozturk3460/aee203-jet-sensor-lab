/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/testProcedures.js — 8 Structured, Repeatable Instrumentation Lab Tests (TP-01 .. TP-08)
 *
 * Each test defines:
 *   - id, objective (EN/TR), exact settings, numbered steps (EN/TR)
 *   - analytical expected formula & tolerance
 *   - apply(ctx): configures existing lab sliders/toggles automatically
 *   - evaluate(state): computes live observed value and PASS / FAIL / READY status
 */

import { getLang, t } from './i18n.js';

export const TEST_PROCEDURES = [
    {
        id: 'TP-01',
        title: { en: 'Time Constant Verification (63.2% Rule)', tr: 'Zaman Sabiti Doğrulaması (%63.2 Kuralı)' },
        objective: {
            en: 'Verify that a 1st-order sensor reaches 63.21% of a step input at t = τ.',
            tr: '1. derece bir sensörün basamak girdide t = τ anında %63.21 seviyesine ulaştığını doğrulamak.'
        },
        settingsText: {
            en: 'SL 80% Ref · St. 5 · Type-K (τ = 0.40 s) · Noise σ = 0 K · Lag ON · EMA Off',
            tr: 'SL %80 Ref · İst. 5 · K-Tipi (τ = 0.40 s) · Gürültü σ = 0 K · Gecikme AÇIK · EMA Kapalı'
        },
        steps: {
            en: ['Click "Apply settings" to configure St. 5 Type-K with σ = 0 K at 80% throttle.', 'Click "+20% Step" in the action bar (80% → 100%).', 'Wait 0.40 s (1τ) and read the captured % response below.'],
            tr: ['İst. 5 K-Tipi (σ = 0 K, %80 gaz) için "Ayarları uygula"ya tıklayın.', 'Aksiyon barında "+%20 Basamak" (%80 → %100) butonuna basın.', '0.40 s (1τ) bekleyip aşağıda yakalanan % tepkiyi okuyun.']
        },
        expected: '1 − e⁻¹ = 63.21% (±2.0%)',
        preset: { station: 'st5', sensor: 'type-k', engine: { throttle: 80 }, sensorCfg: { tau: 0.40, lagEnabled: true, noiseEnabled: false, sigma: 0, driftEnabled: false, adcBits: 'ideal' }, ema: 0, openPlot: 'st5' },
        evaluate: (state) => {
            const sc = state.stepCapture;
            if (!sc || sc.status !== 'done') return { observed: '—', status: 'pending' };
            const pass = Math.abs(sc.achievedPct - 63.212) <= 2.0 && !sc.saturatedDuringStep;
            return { observed: `${sc.achievedPct.toFixed(2)}% at t=${sc.tau.toFixed(2)} s`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-02',
        title: { en: 'Gaussian Noise σ Estimation', tr: 'Gauss Gürültüsü σ Kestirimi' },
        objective: {
            en: 'Verify sample standard deviation s over N = 100 steady samples matches set σ.',
            tr: 'N = 100 kararlı örnek üzerinden hesaplanan s standart sapmasının ayarlanan σ ile eşleştiğini doğrulamak.'
        },
        settingsText: {
            en: 'SL 80% Ref · St. 5 · Type-K · σ = 4.5 K · Lag OFF · Drift OFF · EMA Off',
            tr: 'SL %80 Ref · İst. 5 · K-Tipi · σ = 4.5 K · Gecikme KAPALI · Kayma KAPALI · EMA Kapalı'
        },
        steps: {
            en: ['Click "Apply settings" and open the St. 5 live plot.', 'Wait 5 s (N = 100 samples) at steady 80% throttle.', 'Compare observed sample std dev s against σ = 4.5 K.'],
            tr: ['"Ayarları uygula"ya tıklayın ve İst. 5 canlı grafiğini açın.', 'Kararlı %80 gazda 5 s (N = 100 örnek) bekleyin.', 'Gözlenen örneklem standart sapması s değerini σ = 4.5 K ile kıyaslayın.']
        },
        expected: 's = 4.5 K (±25% for N = 100)',
        preset: { station: 'st5', sensor: 'type-k', engine: { throttle: 80 }, sensorCfg: { lagEnabled: false, noiseEnabled: true, sigma: 4.5, driftEnabled: false, adcBits: 'ideal' }, ema: 0, openPlot: 'st5' },
        evaluate: (state) => {
            const buf = state.history.st5;
            if (!buf || buf.length < 40 || state.channels.st5.sensorId !== 'type-k') return { observed: 'N < 40', status: 'pending' };
            const slice = buf.slice(-100);
            const mean = slice.reduce((a, p) => a + p.y2, 0) / slice.length;
            const s = Math.sqrt(slice.reduce((a, p) => a + (p.y2 - mean) ** 2, 0) / (slice.length - 1));
            const pass = Math.abs(s - 4.5) / 4.5 <= 0.25;
            return { observed: `s = ${s.toFixed(2)} K (N=${slice.length})`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-03',
        title: { en: 'Zero Offset (Systematic Bias) Detection', tr: 'Sıfır Sapması (Sistematik Hata) Tespiti' },
        objective: {
            en: 'Inject a known zero offset b₀ = +15.0 K and verify systematic bias = ȳ − x̄_true.',
            tr: 'Bilinen b₀ = +15.0 K sıfır sapması enjekte edip sistematik sapmayı (ȳ − x̄_gerçek) doğrulamak.'
        },
        settingsText: {
            en: 'SL 80% Ref · St. 5 · PT100 · b₀ = +15.0 K · d = 0 · σ = 0.8 K · Lag OFF',
            tr: 'SL %80 Ref · İst. 5 · PT100 · b₀ = +15.0 K · d = 0 · σ = 0.8 K · Gecikme KAPALI'
        },
        steps: {
            en: ['Click "Apply settings" to inject b₀ = +15.0 K on St. 5 PT100.', 'Observe the cyan trace shifted upward above the yellow trace.', 'Check systematic bias in the error decomposition strip.'],
            tr: ['İst. 5 PT100 üzerinde b₀ = +15.0 K enjekte etmek için "Ayarları uygula"ya tıklayın.', 'Camgöbeği izin sarı izin üzerinde kaydığını gözlemleyin.', 'Hata ayrıştırma şeridinde sistematik sapmayı kontrol edin.']
        },
        expected: 'bias = +15.0 K (±1.0 K)',
        preset: { station: 'st5', sensor: 'pt100', engine: { throttle: 80 }, sensorCfg: { lagEnabled: false, noiseEnabled: true, sigma: 0.8, driftEnabled: true, offset: 15.0, driftRate: 0, adcBits: '16' }, ema: 0, openPlot: 'st5' },
        evaluate: (state) => {
            const r = state.readings.st5;
            if (!r || !state.channels.st5.config.driftEnabled) return { observed: '—', status: 'pending' };
            const pass = Math.abs(r.absError - 15.0) <= 2.0;
            return { observed: `${r.absError >= 0 ? '+' : ''}${r.absError.toFixed(2)} K`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-04',
        title: { en: 'Time-Dependent Drift Rate (d·t)', tr: 'Zamana Bağlı Kayma Hızı (d·t)' },
        objective: {
            en: 'Verify linear error growth Δe = d · Δt with drift rate d = +0.50 K/s.',
            tr: 'd = +0.50 K/s kayma hızıyla doğrusal hata artışını (Δe = d · Δt) doğrulamak.'
        },
        settingsText: {
            en: 'SL 80% Ref · St. 5 · Type-K · b₀ = 0 · d = +0.50 K/s · σ = 0 K · Lag OFF',
            tr: 'SL %80 Ref · İst. 5 · K-Tipi · b₀ = 0 · d = +0.50 K/s · σ = 0 K · Gecikme KAPALI'
        },
        steps: {
            en: ['Click "Apply settings" (resets drift clock t = 0).', 'Wait 10 s and observe steady upward ramp on the cyan trace.', 'Confirm absolute error grows at +0.50 K/s (~+5.0 K at t = 10 s).'],
            tr: ['"Ayarları uygula"ya tıklayın (kayma saati t = 0 sıfırlanır).', '10 s bekleyip camgöbeği izdeki doğrusal artışı izleyin.', 'Mutlak hatanın +0.50 K/s hızla büyüdüğünü doğrulayın (t = 10 s anında ~+5.0 K).']
        },
        expected: 'd = +0.50 K/s (e(t) = d·t ± 3.5 K NL)',
        preset: { station: 'st5', sensor: 'type-k', engine: { throttle: 80 }, sensorCfg: { lagEnabled: false, noiseEnabled: false, sigma: 0, driftEnabled: true, offset: 0, driftRate: 0.50, adcBits: 'ideal' }, ema: 0, openPlot: 'st5' },
        evaluate: (state) => {
            const ch = state.channels.st5;
            const r = state.readings.st5;
            if (!r || !ch.config.driftEnabled || ch.config.driftRate === 0) return { observed: '—', status: 'pending' };
            const expectedDrift = ch.config.driftRate * ch.driftTime;
            const pass = ch.driftTime >= 2.0 && Math.abs(r.driftError - expectedDrift) <= 0.25;
            return { observed: `drift = +${r.driftError.toFixed(2)} K @ t=${ch.driftTime.toFixed(1)} s`, status: ch.driftTime < 2.0 ? 'pending' : (pass ? 'pass' : 'fail') };
        }
    },
    {
        id: 'TP-05',
        title: { en: 'ADC Resolution & Quantization Step', tr: 'ADC Çözünürlüğü ve Nicemleme Adımı' },
        objective: {
            en: 'Compare coarse 8-bit ADC staircase steps against 16-bit precision on St. 3 P3.',
            tr: 'İst. 3 P3 üzerinde kaba 8-bit ADC basamaklanmasını 16-bit hassasiyetle kıyaslamak.'
        },
        settingsText: {
            en: 'SL 80% Ref · St. 3 · Bourdon (FS = 1,200 kPa) · 8-bit ADC · σ = 0 kPa · H = 0',
            tr: 'SL %80 Ref · İst. 3 · Bourdon (FS = 1,200 kPa) · 8-bit ADC · σ = 0 kPa · H = 0'
        },
        steps: {
            en: ['Click "Apply settings" to set 8-bit ADC on St. 3 Bourdon.', 'Slowly drag the throttle lever and observe staircase jumps on the cyan trace.', 'Switch ADC to 16b and confirm LSB shrinks from 4.69 kPa to 0.018 kPa.'],
            tr: ['İst. 3 Bourdon\'da 8-bit ADC için "Ayarları uygula"ya tıklayın.', 'Gaz kolunu yavaşça kaydırıp camgöbeği izdeki basamaklanmayı izleyin.', 'ADC\'yi 16b yapıp LSB\'nin 4.69 kPa\'dan 0.018 kPa\'ya düştüğünü doğrulayın.']
        },
        expected: 'LSB_8b = 1200/256 = 4.69 kPa (±0.05 kPa)',
        preset: { station: 'st3', sensor: 'bourdon', engine: { throttle: 80 }, sensorCfg: { lagEnabled: false, noiseEnabled: false, sigma: 0, driftEnabled: false, hysteresisEnabled: false, adcBits: '8' }, ema: 0, openPlot: 'st3' },
        evaluate: (state) => {
            const r = state.readings.st3;
            if (!r || state.channels.st3.config.adcBits !== '8') return { observed: 'Set 8b on St. 3', status: 'pending' };
            const pass = Math.abs(r.qStep - 1200 / 256) <= 0.05;
            return { observed: `LSB = ${r.qStep.toFixed(2)} kPa`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-06',
        title: { en: 'Range Saturation / Clipping (PT100 1123 K)', tr: 'Aralık Doyumu / Kırpma (PT100 1123 K)' },
        objective: {
            en: 'Exceed the PT100 RTD 1123 K (850 °C) ceiling at 100% throttle and quantify clipping error.',
            tr: '%100 gazda PT100 RTD 1123 K (850 °C) üst sınırını aşıp kırpma hatasını ölçmek.'
        },
        settingsText: {
            en: 'SL 100% TO/GA · St. 5 · PT100 (max 1123 K) · Saturation ON',
            tr: 'SL %100 TO/GA · İst. 5 · PT100 (maks 1123 K) · Doyum AÇIK'
        },
        steps: {
            en: ['Click "Apply settings" to command 100% throttle on St. 5 PT100.', 'Wait ~5 s for thermal lag (τ = 1.8 s) to hit the 1123 K orange dashed ceiling.', 'Confirm STATUS turns SATURATED and error reaches −134.9 K (−10.7%).'],
            tr: ['İst. 5 PT100\'de %100 gaz için "Ayarları uygula"ya tıklayın.', 'Termal gecikmenin (τ = 1.8 s) 1123 K turuncu sınıra ulaşması için ~5 s bekleyin.', 'DURUM\'un DOYUMDA olduğunu ve hatanın −134.9 K (−%10.7) olduğunu doğrulayın.']
        },
        expected: 'y_meas = 1123.0 K, SATURATED (x_true ≈ 1257.9 K)',
        preset: { station: 'st5', sensor: 'pt100', engine: { throttle: 100 }, sensorCfg: { lagEnabled: true, tau: 1.8, noiseEnabled: false, sigma: 0, driftEnabled: false, adcBits: '16' }, ema: 0, openPlot: 'st5' },
        evaluate: (state) => {
            const r = state.readings.st5;
            if (!r || state.channels.st5.sensorId !== 'pt100') return { observed: '—', status: 'pending' };
            const pass = r.isSaturated && Math.abs(r.yMeas - 1123.0) <= 1.0;
            return { observed: `${r.yMeas.toFixed(1)} K (${r.isSaturated ? 'SAT' : 'OK'})`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-07',
        title: { en: 'Mechanical Hysteresis Loop (Bourdon 28 kPa)', tr: 'Mekanik Histerezis Döngüsü (Bourdon 28 kPa)' },
        objective: {
            en: 'Verify direction-dependent rising vs. falling deadband H = 28 kPa on the Bourdon gauge.',
            tr: 'Bourdon göstergesinde yöne bağlı artış/azalış ölü bandını (H = 28 kPa) doğrulamak.'
        },
        settingsText: {
            en: 'St. 3 · Bourdon · H = 28.0 kPa · Hysteresis ON · σ = 0 kPa · Calibration Tab',
            tr: 'İst. 3 · Bourdon · H = 28.0 kPa · Histerezis AÇIK · σ = 0 kPa · Kalibrasyon Sekmesi'
        },
        steps: {
            en: ['Click "Apply settings" to configure St. 3 Bourdon (H = 28 kPa).', 'Open the "Calibration" tab and click "Run Calibration Sweep".', 'Verify Hysteresis = 28.0 kPa (2.33% FS), then set H = 0 and re-run to confirm loop closes.'],
            tr: ['İst. 3 Bourdon (H = 28 kPa) için "Ayarları uygula"ya tıklayın.', '"Kalibrasyon" sekmesini açıp "Kalibrasyon Taraması Başlat"a basın.', 'Histerezis = 28.0 kPa (%2.33 FS) değerini doğrulayın; H = 0 yapınca döngünün kapandığını görün.']
        },
        expected: 'H = 28.0 kPa (2.33% FS, ±0.4% FS)',
        preset: { station: 'st3', sensor: 'bourdon', engine: { throttle: 80 }, sensorCfg: { lagEnabled: false, noiseEnabled: false, sigma: 0, driftEnabled: false, hysteresisEnabled: true, hysteresis: 28.0, adcBits: 'ideal' }, ema: 0, openTab: 'tab-calibration' },
        evaluate: (state) => {
            const cal = state.lastCalibration;
            if (!cal || cal.sensorId !== 'bourdon') return { observed: 'Run Calibration', status: 'pending' };
            const pass = Math.abs(cal.metrics.hysteresisUnits - 28.0) <= 2.0;
            return { observed: `${cal.metrics.hysteresisUnits.toFixed(1)} kPa (${cal.metrics.hysteresisPctFS.toFixed(2)}%FS)`, status: pass ? 'pass' : 'fail' };
        }
    },
    {
        id: 'TP-08',
        title: { en: 'Wheatstone Bridge Gain & Thermal Drift (1/4 vs Full)', tr: 'Wheatstone Köprü Kazancı ve Termal Kayma (Çeyrek vs Tam)' },
        objective: {
            en: 'Verify 4× output sensitivity gain and 95% thermal drift rejection when switching Quarter → Full Bridge.',
            tr: 'Çeyrek → Tam Köprü geçişinde 4× çıkış kazancı ve %95 termal kayma bastırmasını doğrulamak.'
        },
        settingsText: {
            en: 'SL 80% · ISA ΔT = +25 K · Thrust Stand · Drift ON · Compare 1/4 vs Full Bridge',
            tr: 'SL %80 · ISA ΔT = +25 K · İtki Sehpası · Kayma AÇIK · Çeyrek ve Tam Köprü kıyasla'
        },
        steps: {
            en: ['Click "Apply settings" (ISA +25 K, Quarter Bridge, V_out ≈ 3.19 mV, thermal bias ≈ +300 N).', 'Switch Wheatstone Bridge Mode from 1/4 Bridge to Full Bridge.', 'Verify V_out quadruples to ~12.75 mV and thermal drift drops to ~+15 N (−95%).'],
            tr: ['"Ayarları uygula"ya tıklayın (ISA +25 K, Çeyrek Köprü, V_out ≈ 3.19 mV, kayma ≈ +300 N).', 'Wheatstone Köprü Modunu Çeyrek Köprü\'den Tam Köprü\'ye alın.', 'V_out\'un ~12.75 mV\'ye (4×) çıktığını ve termal kaymanın ~+15 N\'ye (−%95) düştüğünü doğrulayın.']
        },
        expected: 'Full Bridge: V_out ≈ 12.75 mV (4×), Drift ≤ 35 N (FS = 25,000 N)',
        preset: { station: 'thrust', sensor: 'strain-gauge', engine: { throttle: 80, deltaT_ISA: 25 }, sensorCfg: { bridgeMode: 'quarter', driftEnabled: true, noiseEnabled: true, lagEnabled: true }, ema: 0, openPlot: 'thrust' },
        evaluate: (state) => {
            const r = state.readings.thrust;
            if (!r || !r.bridgeInfo) return { observed: '—', status: 'pending' };
            const isFull = r.bridgeInfo.mode === 'full';
            const pass = isFull && r.bridgeInfo.vOut_mV >= 11.5 && Math.abs(r.driftError) <= 35;
            return {
                observed: `${r.bridgeInfo.mode.toUpperCase()}: ${r.bridgeInfo.vOut_mV.toFixed(2)} mV, drift ${r.driftError >= 0 ? '+' : ''}${r.driftError.toFixed(0)} N`,
                status: isFull ? (pass ? 'pass' : 'fail') : 'pending'
            };
        }
    }
];

/**
 * Render all 8 structured test procedure cards into container and bind Apply buttons.
 */
export function renderTestProceduresTab(container, state, onApplyPreset) {
    if (!container) return;
    const lang = getLang();

    const cardsHtml = TEST_PROCEDURES.map((tp) => {
        const res = tp.evaluate(state);
        const badgeClass = res.status === 'pass' ? 'badge-ok' : res.status === 'fail' ? 'badge-err' : 'badge-pending';
        const badgeText = res.status === 'pass' ? t('indPass') : res.status === 'fail' ? t('indFail') : t('tpPending');
        const stepsHtml = tp.steps[lang].map((s) => `<li>${s}</li>`).join('');

        return `
        <article class="proc-item tp-card">
            <div class="proc-head">
                <div class="tp-title-line">
                    <span class="tp-id mono">${tp.id}</span>
                    <h4>${tp.title[lang]}</h4>
                </div>
                <div class="tp-head-right">
                    <span class="badge ${badgeClass}">${badgeText}</span>
                    <button type="button" class="btn-xs" data-tp-apply="${tp.id}">${t('tpApplyBtn')}</button>
                </div>
            </div>
            <p class="tp-obj">${tp.objective[lang]}</p>
            <div class="tp-settings mono">${tp.settingsText[lang]}</div>
            <ol class="tp-steps">${stepsHtml}</ol>
            <div class="tp-footer mono">
                <span><strong>${t('tpExpectedLbl')}</strong> ${tp.expected}</span>
                <span><strong>${t('tpObservedLbl')}</strong> <span class="${res.status === 'pass' ? 'text-ok' : res.status === 'fail' ? 'val-red' : 'val-cyan'}">${res.observed}</span></span>
            </div>
        </article>`;
    }).join('');

    container.innerHTML = `
        <p class="val-note">${t('tpHeaderNote')}</p>
        <div class="tp-grid">${cardsHtml}</div>
    `;

    container.querySelectorAll('[data-tp-apply]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-tp-apply');
            const tp = TEST_PROCEDURES.find((item) => item.id === id);
            if (tp && typeof onApplyPreset === 'function') {
                onApplyPreset(tp);
            }
        });
    });
}
