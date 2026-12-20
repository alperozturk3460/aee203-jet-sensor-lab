/**
 * AEE203 Modular Jet Engine & Multi-Sensor Measurement Lab
 * js/charts.js — Real-Time Metric Drawer Plot & Engine Station P/T Profile Plot (Chart.js)
 *
 * Strictly enforces 'en-US' numeric formatting on all Y-axis ticks & tooltips (comma thousands, dot decimals)
 * independent of browser/OS locale.
 */

import { t } from './i18n.js';

const CHART_COLORS = Object.freeze({
    trueLine: '#facc15',        // Channel 1 Yellow — True Physical Value
    measLine: '#38bdf8',        // Channel 2 Cyan — Measured Sensor Output
    satLine:  '#f97316',        // Orange dashed saturation ceiling
    pressureBar: 'rgba(56, 189, 248, 0.42)',
    pressureBorder: '#38bdf8',
    tempLine: '#facc15',
    grid: 'rgba(255, 255, 255, 0.06)',
    text: '#d4d8e0',
    mutedText: '#8b929e'
});

function formatEnUsTick(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return String(value);
    return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export class LabCharts {
    /**
     * @param {HTMLCanvasElement} timeSeriesCanvas
     * @param {HTMLCanvasElement} stationProfileCanvas
     * @param {number} maxPoints Rolling window sample count (400 samples = 20 s at dt = 0.05 s)
     */
    constructor(timeSeriesCanvas, stationProfileCanvas, maxPoints = 400) {
        this.maxPoints = maxPoints;
        this.tsCanvas = timeSeriesCanvas;
        this.profileCanvas = stationProfileCanvas;
        this.available = typeof window !== 'undefined' && typeof window.Chart === 'function';

        this.tsData = {
            labels: [],
            trueVals: [],
            measVals: [],
            satCeiling: []
        };

        this.currentMeta = {
            titleKey: 'qtyT5',
            unit: 'K',
            hasMeasured: true,
            showCeiling: false,
            rangeMax: null,
            isCoarseQuant: false
        };

        if (!this.available) {
            this._renderFallback(timeSeriesCanvas, 'Chart.js CDN unavailable. Check internet connection to display live plots.');
            this._renderFallback(stationProfileCanvas, 'Chart.js CDN unavailable. Check internet connection to display station profiles.');
            return;
        }

        this._initTimeSeriesChart();
        this._initStationProfileChart();
    }

    _renderFallback(canvas, message) {
        if (!canvas || !canvas.parentElement) return;
        const msg = document.createElement('div');
        msg.className = 'chart-fallback';
        msg.textContent = message;
        canvas.parentElement.appendChild(msg);
    }

    _initTimeSeriesChart() {
        const ctx = this.tsCanvas.getContext('2d');
        this.timeSeriesChart = new window.Chart(ctx, {
            type: 'line',
            data: {
                labels: this.tsData.labels,
                datasets: [
                    {
                        label: t('chartTrueLabel'),
                        data: this.tsData.trueVals,
                        borderColor: CHART_COLORS.trueLine,
                        backgroundColor: 'rgba(250, 204, 21, 0.06)',
                        borderWidth: 2.0,
                        pointRadius: 0,
                        tension: 0.04,
                        order: 2
                    },
                    {
                        label: t('chartMeasLabel'),
                        data: this.tsData.measVals,
                        borderColor: CHART_COLORS.measLine,
                        backgroundColor: 'rgba(56, 189, 248, 0.06)',
                        borderWidth: 1.9,
                        pointRadius: 0,
                        tension: 0,
                        order: 1
                    },
                    {
                        label: 'Saturation Ceiling',
                        data: this.tsData.satCeiling,
                        borderColor: CHART_COLORS.satLine,
                        borderDash: [6, 5],
                        borderWidth: 1.5,
                        pointRadius: 0,
                        fill: false,
                        hidden: true,
                        order: 3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: CHART_COLORS.text,
                            boxWidth: 14,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 11 },
                            filter: (legendItem, chartData) => {
                                const ds = chartData.datasets[legendItem.datasetIndex];
                                return Boolean(ds && !ds.hidden);
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: '#111317',
                        borderColor: '#2a2e36',
                        borderWidth: 1,
                        titleFont: { family: 'ui-monospace, Consolas, monospace' },
                        bodyFont: { family: 'ui-monospace, Consolas, monospace' },
                        callbacks: {
                            title: (items) => (items.length ? `t = ${items[0].label} s` : ''),
                            label: (item) => {
                                const val = Number(item.raw).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2
                                });
                                return `${item.dataset.label}: ${val} ${this.currentMeta.unit}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        title: {
                            display: true,
                            text: t('chartTimeAxis'),
                            color: CHART_COLORS.mutedText,
                            font: { size: 11.5, weight: '600' }
                        },
                        ticks: {
                            color: CHART_COLORS.mutedText,
                            maxTicksLimit: 10,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 10.5 }
                        },
                        grid: { color: CHART_COLORS.grid }
                    },
                    y: {
                        title: {
                            display: true,
                            text: `${t('qtyT5')} (K)`,
                            color: CHART_COLORS.mutedText,
                            font: { size: 11.5, weight: '600' }
                        },
                        ticks: {
                            color: CHART_COLORS.mutedText,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 10.5 },
                            callback: formatEnUsTick
                        },
                        grid: { color: CHART_COLORS.grid }
                    }
                }
            }
        });
    }

    _initStationProfileChart() {
        const ctx = this.profileCanvas.getContext('2d');
        this.stationProfileChart = new window.Chart(ctx, {
            type: 'bar',
            data: {
                labels: [t('profSt0'), t('profSt2'), t('profSt3'), t('profSt4'), t('profSt5')],
                datasets: [
                    {
                        type: 'bar',
                        label: t('chartPressureLabel'),
                        data: [101.3, 101.3, 814.7, 782.1, 321.1],
                        backgroundColor: CHART_COLORS.pressureBar,
                        borderColor: CHART_COLORS.pressureBorder,
                        borderWidth: 1.5,
                        borderRadius: 4,
                        yAxisID: 'yPressure',
                        order: 2
                    },
                    {
                        type: 'line',
                        label: t('chartTempLabel'),
                        data: [288.2, 288.2, 557.3, 1336.0, 1100.4],
                        borderColor: CHART_COLORS.tempLine,
                        backgroundColor: CHART_COLORS.tempLine,
                        borderWidth: 2.6,
                        pointRadius: 5,
                        pointHoverRadius: 7,
                        pointBackgroundColor: '#090b0d',
                        pointBorderWidth: 2.4,
                        tension: 0.22,
                        yAxisID: 'yTemp',
                        order: 1
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 100 },
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: CHART_COLORS.text,
                            boxWidth: 14,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 11 },
                            filter: (legendItem, chartData) => {
                                const ds = chartData.datasets[legendItem.datasetIndex];
                                return Boolean(ds && !ds.hidden);
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: '#111317',
                        borderColor: '#2a2e36',
                        borderWidth: 1,
                        bodyFont: { family: 'ui-monospace, Consolas, monospace' },
                        callbacks: {
                            label: (item) => {
                                const unit = item.dataset.yAxisID === 'yPressure' ? 'kPa' : 'K';
                                const val = Number(item.raw).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2
                                });
                                return `${item.dataset.label}: ${val} ${unit}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        title: {
                            display: true,
                            text: t('chartStationAxis'),
                            color: CHART_COLORS.mutedText,
                            font: { size: 11.5, weight: '600' }
                        },
                        ticks: {
                            color: CHART_COLORS.text,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 10.5 }
                        },
                        grid: { color: CHART_COLORS.grid }
                    },
                    yPressure: {
                        type: 'linear',
                        position: 'left',
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: t('chartPressureLabel'),
                            color: CHART_COLORS.pressureBorder,
                            font: { size: 11.5, weight: '600' }
                        },
                        ticks: {
                            color: CHART_COLORS.pressureBorder,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 10.5 },
                            callback: formatEnUsTick
                        },
                        grid: { color: CHART_COLORS.grid }
                    },
                    yTemp: {
                        type: 'linear',
                        position: 'right',
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: t('chartTempLabel'),
                            color: CHART_COLORS.tempLine,
                            font: { size: 11.5, weight: '600' }
                        },
                        ticks: {
                            color: CHART_COLORS.tempLine,
                            font: { family: 'ui-monospace, Consolas, monospace', size: 10.5 },
                            callback: formatEnUsTick
                        },
                        grid: { drawOnChartArea: false }
                    }
                }
            }
        });
    }

    /**
     * Configure the drawer time-series plot for any clickable metric and populate it with buffered history.
     *
     * @param {Object} meta  { titleKey, unit, hasMeasured, showCeiling, rangeMax, isCoarseQuant }
     * @param {Array}  history Array of { t, y1, y2 } samples
     */
    loadMetricSeries(meta, history = []) {
        this.currentMeta = { ...meta };
        if (!this.available || !this.timeSeriesChart) return;

        const dsTrue = this.timeSeriesChart.data.datasets[0];
        const dsMeas = this.timeSeriesChart.data.datasets[1];
        const dsCeil = this.timeSeriesChart.data.datasets[2];

        dsTrue.label = meta.hasMeasured ? t('chartTrueLabel') : t('chartSingleLabel');
        dsMeas.label = t('chartMeasLabel');
        dsMeas.hidden = !meta.hasMeasured;
        dsMeas.stepped = meta.isCoarseQuant ? 'before' : false;

        dsCeil.hidden = !(meta.showCeiling && Number.isFinite(meta.rangeMax));
        if (meta.showCeiling && Number.isFinite(meta.rangeMax)) {
            dsCeil.label = t('chartCeilingFmt', {
                max: Number(meta.rangeMax).toLocaleString('en-US'),
                unit: meta.unit
            });
        } else {
            dsCeil.label = '';
        }

        this.timeSeriesChart.options.scales.y.title.text = `${t(meta.titleKey)} (${meta.unit})`;
        this.timeSeriesChart.options.scales.x.title.text = t('chartTimeAxis');

        this.tsData.labels.length = 0;
        this.tsData.trueVals.length = 0;
        this.tsData.measVals.length = 0;
        this.tsData.satCeiling.length = 0;

        for (const pt of history) {
            this.tsData.labels.push(pt.t.toFixed(2));
            this.tsData.trueVals.push(pt.y1);
            this.tsData.measVals.push(pt.y2);
            this.tsData.satCeiling.push(meta.rangeMax);
        }

        this.timeSeriesChart.update('none');
    }

    clearTimeSeries() {
        this.tsData.labels.length = 0;
        this.tsData.trueVals.length = 0;
        this.tsData.measVals.length = 0;
        this.tsData.satCeiling.length = 0;
        if (this.available && this.timeSeriesChart) {
            this.timeSeriesChart.update('none');
        }
    }

    /**
     * Append a live sample to the currently open drawer plot.
     */
    pushTimeSeriesSample(timeSec, y1, y2 = null, isCoarseQuant = false) {
        if (!this.available || !this.timeSeriesChart) return;

        this.tsData.labels.push(timeSec.toFixed(2));
        this.tsData.trueVals.push(y1);
        this.tsData.measVals.push(y2);
        this.tsData.satCeiling.push(this.currentMeta.rangeMax);

        if (this.tsData.labels.length > this.maxPoints) {
            this.tsData.labels.shift();
            this.tsData.trueVals.shift();
            this.tsData.measVals.shift();
            this.tsData.satCeiling.shift();
        }

        this.timeSeriesChart.data.datasets[1].stepped = isCoarseQuant ? 'before' : false;
        this.timeSeriesChart.update('none');
    }

    /**
     * Refresh the Station Pressure & Temperature Profile across Stations 0, 2, 3, 4, 5.
     */
    updateStationProfile(cycle) {
        if (!this.available || !this.stationProfileChart) return;

        this.stationProfileChart.data.datasets[0].data = [
            cycle.P0_kPa,
            cycle.P2_kPa,
            cycle.P3_kPa,
            cycle.P4_kPa,
            cycle.P5_kPa
        ];
        this.stationProfileChart.data.datasets[1].data = [
            cycle.T0,
            cycle.T2,
            cycle.T3,
            cycle.T4,
            cycle.T5
        ];
        this.stationProfileChart.update('none');
    }

    /**
     * Refresh all chart legends, axis titles, and station labels live on language switch.
     */
    updateLanguage() {
        if (!this.available) return;

        if (this.timeSeriesChart) {
            const m = this.currentMeta;
            this.timeSeriesChart.data.datasets[0].label = m.hasMeasured ? t('chartTrueLabel') : t('chartSingleLabel');
            this.timeSeriesChart.data.datasets[1].label = t('chartMeasLabel');
            if (m.showCeiling && Number.isFinite(m.rangeMax)) {
                this.timeSeriesChart.data.datasets[2].label = t('chartCeilingFmt', {
                    max: Number(m.rangeMax).toLocaleString('en-US'),
                    unit: m.unit
                });
            } else {
                this.timeSeriesChart.data.datasets[2].label = '';
            }
            this.timeSeriesChart.options.scales.x.title.text = t('chartTimeAxis');
            this.timeSeriesChart.options.scales.y.title.text = `${t(m.titleKey)} (${m.unit})`;
            this.timeSeriesChart.update('none');
        }

        if (this.stationProfileChart) {
            this.stationProfileChart.data.labels = [
                t('profSt0'),
                t('profSt2'),
                t('profSt3'),
                t('profSt4'),
                t('profSt5')
            ];
            this.stationProfileChart.data.datasets[0].label = t('chartPressureLabel');
            this.stationProfileChart.data.datasets[1].label = t('chartTempLabel');
            this.stationProfileChart.options.scales.x.title.text = t('chartStationAxis');
            this.stationProfileChart.options.scales.yPressure.title.text = t('chartPressureLabel');
            this.stationProfileChart.options.scales.yTemp.title.text = t('chartTempLabel');
            this.stationProfileChart.update('none');
        }
    }

    resize() {
        if (!this.available) return;
        if (this.timeSeriesChart) this.timeSeriesChart.resize();
        if (this.stationProfileChart) this.stationProfileChart.resize();
    }
}
