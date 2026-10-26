import uPlot from '/static/vendor/uplot/uPlot.esm.js';

import { createTranslator, formatNumber, readJson } from './i18n.js';

const t = createTranslator();
const data = readJson('chart-data');
const container = document.getElementById('sample-chart');

if (data && container) {
  const size = () => ({ width: container.clientWidth, height: 240 });
  const chart = new uPlot(
    {
      ...size(),
      scales: { x: { time: false } },
      legend: { show: false },
      axes: [
        { label: t('home.chart.xAxis'), values: (_, ticks) => ticks.map((v) => formatNumber(v)) },
        { label: t('home.chart.yAxis'), values: (_, ticks) => ticks.map((v) => formatNumber(v)) },
      ],
      series: [
        {},
        { label: t('home.chart.series'), stroke: '#198754', fill: 'rgba(25, 135, 84, 0.15)', width: 2 },
      ],
    },
    [data.hours, data.values],
    container,
  );
  new ResizeObserver(() => chart.setSize(size())).observe(container);
}
