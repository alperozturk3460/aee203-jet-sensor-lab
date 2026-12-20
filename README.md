# AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab

An interactive, pure client-side web laboratory built for **AEE203 Measurement & Instrumentation**. It couples a 1D steady-state single-shaft turbojet Brayton cycle with realistic multi-sensor measurement chains (1st-order exponential lag, backlash hysteresis, static nonlinearity, zero offset & time-dependent drift, Gaussian noise, range saturation, ADC quantization `LSB = FS / 2^n`, and digital EMA low-pass filtering) in strict SI units with a live `EN | TR` language switcher.

## Workspace Views
- **Experiment (`Deney` — default):** Animated 2D turbojet cutaway (selectable Pitot/Spike inlet, 3–9 stage Axial or Centrifugal compressor, IGV angle, Annular/Can-Annular/Can combustor, Convergent/C-D nozzle, afterburner), vertical cockpit thrust lever, 3×3 clickable sensor cards (`T2/T0`, `P2/P0`, `P3`, `T5/EGT`, `RPM`, `Thrust F`, `ṁ`, `ΔT`, `ΔP/EPR`), on-demand live YT oscilloscope plot with `N = 100` error decomposition (`bias`, `s`, `RMSE`, `%FS`, `95% CI`), live 2D physical transducer animations, and PNG/CSV export.
- **Validation (`Doğrulama`):** Live `Model` measurement-chain & equations view, `Calibration` 11-point staircase & hysteresis deviation loop analyzer, `Validation Table` (Reference Case + independent closed-form analytical oracles + editable textbook Brayton comparator), and 8 repeatable `Test Procedures` (`TP-01`–`TP-08`).

## Running Locally
Because the project uses native ES6 modules (`<script type="module">`), open it over HTTP rather than double-clicking `index.html` via `file://`:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in any modern browser (including an incognito window). Zero build step, zero npm install, and zero internet connection are required (Chart.js 4.4.4 is vendored locally in `js/vendor/chart.umd.min.js`).

## Deploying to GitHub Pages
1. Push all project files (`index.html`, `styles.css`, `js/`, `README.md`, `CHANGELOG.md`) to a GitHub repository on the `main` branch.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. GitHub Pages will publish the static site at `https://<username>.github.io/<repo-name>/` within 1–2 minutes.

> **Important (Case-Sensitivity on GitHub Pages):** GitHub Pages serves files from a **case-sensitive** Linux filesystem (unlike Windows/macOS). Always preserve exact file and folder casing (e.g., `js/engineModel.js`, `js/sensorModel.js`, `js/vendor/chart.umd.min.js`) in all HTML `<script>`/`<link>` tags and ES6 `import` statements.
