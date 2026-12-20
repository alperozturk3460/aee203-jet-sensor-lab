# CHANGELOG — AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab

All incremental changes made for the AEE203 course rubric (Tasks 1–7), listing every file and function touched.

## Added Files
- `js/independentValidation.js` — Standalone closed-form analytical verification oracles sharing zero solver code with `engineModel.js` or `sensorModel.js`:
  - `verifyFirstOrderStep(dt)` — Checks `1 − exp(−t/τ)` at `1τ, 2τ, 3τ, 4τ, 5τ`.
  - `verifyWheatstoneBridge()` — Closed-form Quarter/Half/Full bridge `V_out = V_ex·GF·ε / {4,2,1}`.
  - `verifyAdcQuantization()` — Checks `LSB = FS / 2^n` (`8/12/16-bit`) and 2,000-point linear ramp `RMS ≈ LSB / √12`.
  - `verifyGaussianNoise()` — Checks sample std `s` vs `σ` and sample mean `ȳ` within `±3σ/√N` (`N = 2,000`).
  - `computeIdealBraytonOracle(...)` & `verifyBraytonVsIdeal(liveCycle)` — Closed-form ideal air-standard Brayton `η`, `T3`, `w_net` + editable textbook example comparator (`[REF]` placeholder).
  - `verifyFullThrustEquation()` — Hand-computed full thrust `F = ṁ[(1+f)V9 − V0] + (P9−P0)A9` compared against simplified lab `F = ṁ·V9`.
  - `runIndependentValidationSuite(liveCycle, dt)` — Aggregates checks `(a)–(f)` with computed `PASS/FAIL`.
- `js/calibration.js` — Automated 11-point staircase calibration & hysteresis loop analyzer:
  - `runStaircaseCalibration(liveChannel, context, dt, numPoints)` — Ascending/descending sweep settled `≥ 5τ` per point + 3-cycle repeatability pass; computes OLS sensitivity, zero offset, non-linearity (`%FS`), hysteresis (`%FS`), resolution (`LSB`), and repeatability (`%FS`).
  - `CalibrationChart` — Chart.js XY plot (`Ideal`, `OLS Best-Fit`, `Ascending`, `Descending`) with labelled SI axes and `'en-US'` ticks.
- `js/testProcedures.js` — 8 repeatable structured instrumentation tests (`TP-01` through `TP-08`) with `TEST_PROCEDURES` and `renderTestProceduresTab(container, state, onApplyPreset)`.
- `CHANGELOG.md` — This file.

## Modified Files
- `index.html`
  - Added `Model` (`#tab-model`) and `Calibration` (`#tab-calibration`) tabs inside `.screen-tabs` / `.screen-stage`.
  - Replaced static 4-card procedure markup in `#tab-procedure` with dynamic `#testProceduresContainer` (`TP-01`..`TP-08`).
  - Extended `#statsStrip` with systematic `bias`, `√(b²+s²)` error decomposition check, sampling rate/window (`f_s = 20 Hz · N = 100 (5.0 s)`), and transient/drift reliability note.
  - Added `Export PNG` button (`#btnExportPng`) in `#livePlotDrawer`.
- `styles.css`
  - Added styles for `.model-wrap`, `.chain-blocks`, `.model-flag`, `.tb-inputs-grid`, `.tp-grid`, `.tp-card`, `.cal-layout`, `.cal-metrics-grid`, `.stats-main-row`, `.stats-note`, and `.vis-suit-box`.
- `js/validation.js`
  - `renderValidationTab(...)` — Appended Section 3 (Independent Closed-Form Analytical Checks from `js/independentValidation.js`) and Section 4 (Editable Textbook Brayton Example with `[REF]` placeholder and live comparator).
- `js/sensorVisualizer.js`
  - Added `SUITABILITY_NOTES` and updated `_buildShell()` / `setMode()` to render per-sensor factual suitability/limitations derived from `SENSOR_SPECS` (`range`, bandwidth `f_c = 1/(2πτ)`, `LSB`, `σ`).
- `js/i18n.js`
  - Added symmetric EN/TR translation keys for `Model` tab, `Calibration` tab, Independent Validation, Editable Textbook Example, `TP-01`..`TP-08`, Error Decomposition, Sensor Suitability, and PNG Export.
- `js/app.js`
  - `cacheDom()`, `init()`, `bindEvents()`, `switchTab()`, `switchLanguage()`, `renderReadouts()` — Wired `Model`, `Calibration`, and `TP-01`..`TP-08` tabs.
  - `updateLiveStatsStrip()` — Added systematic `bias = ȳ − x̄_true`, `√(bias² + s²)`, and `f_s` / window readout.
  - Added `renderModelTab()`, `runCalibrationSweepUI()`, `refreshTestProceduresTab()`, `applyTestProcedurePreset(tp)`, `buildSettingsSummaryLine()`, and `exportPlotPng()`.
  - `exportCsv()` — Prepended `#` metadata header containing all engine/sensor/filter settings and UTC ISO timestamp.

## Unmodified Physics / Core Sensor Files
- `js/engineModel.js` — Unmodified in this update.
- `js/sensorModel.js` — Unmodified in this update (hysteresis already verified direction-dependent).

## Incremental Fixes (Physics, Validation, ADC & Calibration Deviation Loop)
- `js/engineModel.js` — `evaluateEngineCycle()`: Replaced simplified `F = ṁ·V9` with full static jet thrust `F = ṁ_a[(1 + f_total)·V9 − V0] + (P9 − P0)·A9` (`V0 = 0`, `A9 = ṁ_a(1 + f_total)/(ρ9·V9)`); exposed `F_momentum`, `F_pressure`, `A9`, `rho9`, `f_total` for the Model tab.
- `js/sensorModel.js` — `SensorChannel.step()`: Updated ADC LSB definition from `FS / (2^n − 1)` to standard `FS / 2^n`.
- `js/independentValidation.js` — `verifyBraytonVsIdeal()`, `verifyFullThrustEquation()`, `verifyAdcQuantization()`:
  - Replaced ideal-vs-real Brayton PASS/FAIL with closed-form real-cycle `T3` and `T5` checks (`±0.5%` tolerance, computed PASS/FAIL) plus `INFO`-only rows for ideal air-standard Brayton (`ideal vs real cycle gap (expected)`).
  - Updated full thrust validation to `±1.0%` tolerance against the new `F = ṁ[(1+f)V9 − V0] + (P9−P0)A9` engine output.
- `js/validation.js` — Updated Reference Case `F` hand-calc value (`15,941.2 N`) and added `.badge-info` rendering for `INFO` rows.
- `js/calibration.js` — Added second plot `Deviation (y_meas − x_true) vs x_true` (`CalibrationChart.devChart`) showing ascending & descending hysteresis loop branches; updated resolution to `FS / 2^n`.
- `index.html`, `styles.css`, `js/app.js`, `js/i18n.js`, `js/testProcedures.js`, `js/sensorVisualizer.js` — Added `#calibrationDevCanvas`, live Momentum + Pressure thrust breakdown in `Model` tab, updated `FS / 2^n` LSB labels + one-line note on old `FS/(2^n − 1)` convention.

## Two-View Workspace Split & 25,000 N Load Cell Update
- `index.html`, `styles.css`, `js/i18n.js`, `js/app.js` — Added header `Experiment | Validation` (`Deney | Doğrulama`) segmented view switcher persisted in `localStorage` (`aee203_view_mode`, `try/catch` guarded, default `experiment`).
  - Added one-line Experiment view hint bar with clickable link to Validation view.
  - Tagged existing panels with `.exp-only` / `.val-only` visibility rules (zero duplication or feature removal) and tightened `.screen-stage` (`270px` in Experiment view, `440px` in Validation view) and `.drawer-screen` (`170px`) for clean `1440×900` framing with zero horizontal scroll.
- `js/sensorModel.js`, `js/independentValidation.js`, `js/testProcedures.js`, `js/sensorVisualizer.js`, `js/app.js` — Increased thrust load-cell `rangeMax` from `20,000 N` to `25,000 N` (`12-bit LSB = 6.104 N`, `16-bit LSB = 0.381 N`, `8-bit LSB = 97.66 N`); updated `verifyWheatstoneBridge()` test force to `12,500 N` (50% FS = `500 µε`), `TP-08` expected voltages (`~3.19 mV` Quarter → `~12.75 mV` Full at SL 80% Ref `15,941 N`), and `Model` tab live `ε` readout.

## Calibration Clipping Exclusion, Local Chart.js & Documentation
- `js/calibration.js`, `js/i18n.js` — `runStaircaseCalibration()` now excludes clipped (`isSaturated`) sweep points from OLS best-fit, sensitivity, zero offset, non-linearity, and hysteresis calculations while marking them with red triangle markers (`Clipped (Excluded from Fit)` / `Kırpılmış (Fit Dışı)`) on both `y vs x` and `Deviation (y − x) vs x` plots.
- `js/vendor/chart.umd.min.js`, `index.html` — Vendored Chart.js `4.4.4` locally into `js/vendor/chart.umd.min.js` and replaced the external CDN `<script>` tag in `index.html` for 100% offline/static operation.
- `README.md` — Added project overview, local `python -m http.server` instructions, GitHub Pages deployment steps (`Settings > Pages > main / root`), and case-sensitivity note.
