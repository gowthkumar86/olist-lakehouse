import Chart from 'chart.js/auto';
import { formatCurrencyBRL, formatInteger, formatPercent } from './metrics.js';

const PALETTE = {
  teal: '#0f6256',
  tealFill: 'rgba(15, 98, 86, 0.14)',
  vermilion: '#c4452b',
  vermilionSoft: 'rgba(196, 69, 43, 0.85)',
  amber: '#b47314',
  slate: '#25384d',
  slateSoft: 'rgba(37, 56, 77, 0.22)',
  grid: '#ece8e0',
  tick: '#5c6673',
};

Chart.defaults.font.family = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
Chart.defaults.font.size = 12;
Chart.defaults.color = PALETTE.tick;

const instances = new Map();

function mountChart(canvasId, config) {
  const existing = instances.get(canvasId);
  if (existing) {
    existing.destroy();
  }
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const chart = new Chart(canvas, config);
  instances.set(canvasId, chart);
  return chart;
}

export function renderMonthlyTrendChart(monthlyRows) {
  const labels = monthlyRows.map((r) => r.month);
  const volumes = monthlyRows.map((r) => r.totalOrders);
  const onTime = monthlyRows.map((r) =>
    r.onTimePct !== null ? Number(r.onTimePct.toFixed(2)) : null
  );

  return mountChart('monthly-trend-chart', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'line',
          label: 'On-Time %',
          data: onTime,
          yAxisID: 'yPct',
          borderColor: PALETTE.teal,
          backgroundColor: PALETTE.tealFill,
          borderWidth: 2.5,
          pointRadius: 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: PALETTE.teal,
          tension: 0.25,
          fill: false,
          order: 1,
        },
        {
          type: 'bar',
          label: 'Total Orders',
          data: volumes,
          yAxisID: 'yOrders',
          backgroundColor: PALETTE.slateSoft,
          hoverBackgroundColor: 'rgba(37, 56, 77, 0.38)',
          borderRadius: 4,
          order: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: { boxWidth: 12, usePointStyle: true },
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              if (ctx.dataset.yAxisID === 'yPct') {
                return ` On-Time SLA: ${formatPercent(ctx.parsed.y)}`;
              }
              return ` Total Orders: ${formatInteger(ctx.parsed.y)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
        },
        yPct: {
          type: 'linear',
          position: 'left',
          suggestedMin: 70,
          max: 100,
          grid: { color: PALETTE.grid },
          ticks: {
            callback: (val) => `${val}%`,
          },
        },
        yOrders: {
          type: 'linear',
          position: 'right',
          beginAtZero: true,
          grid: { display: false },
          ticks: {
            callback: (val) => formatInteger(val),
          },
        },
      },
    },
  });
}

export function renderStateLateChart(stateRows, metric = 'lateOrders', selectedState = 'ALL') {
  const sorted = [...stateRows]
    .sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1))
    .slice(0, 12);

  const labels = sorted.map((r) => r.state);
  const values = sorted.map((r) =>
    metric === 'lateRatePct' ? Number((r.lateRatePct ?? 0).toFixed(2)) : r[metric] ?? 0
  );
  const colors = sorted.map((r) =>
    selectedState !== 'ALL' && r.state === selectedState
      ? PALETTE.teal
      : PALETTE.vermilionSoft
  );

  const metricLabel =
    metric === 'lateRatePct'
      ? 'Late Rate (%)'
      : metric === 'lateOrderGmv'
        ? 'Late Order Value (R$)'
        : 'Late Orders';

  return mountChart('state-late-chart', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: metricLabel,
          data: values,
          backgroundColor: colors,
          borderRadius: 4,
          barThickness: 16,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) {
              const raw = ctx.parsed.x;
              if (metric === 'lateRatePct') return ` Late Rate: ${formatPercent(raw)}`;
              if (metric === 'lateOrderGmv') return ` Late GMV: ${formatCurrencyBRL(raw)}`;
              return ` Late Orders: ${formatInteger(raw)}`;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: PALETTE.grid },
          ticks: {
            callback(val) {
              if (metric === 'lateRatePct') return `${val}%`;
              if (metric === 'lateOrderGmv') return formatCurrencyBRL(val, { compact: true });
              return formatInteger(val);
            },
          },
        },
        y: {
          grid: { display: false },
        },
      },
    },
  });
}

export function renderCategoryDelayChart(categoryRows) {
  const top = categoryRows
    .filter((c) => c.avgDelayDays !== null)
    .slice(0, 12);

  const labels = top.map((c) =>
    c.displayName.length > 26 ? `${c.displayName.slice(0, 24)}…` : c.displayName
  );
  const values = top.map((c) => Number(c.avgDelayDays.toFixed(2)));
  const colors = values.map((v) =>
    v >= 2.0 ? PALETTE.vermilion : v >= 1.25 ? PALETTE.amber : PALETTE.slate
  );

  return mountChart('category-delay-chart', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Avg Delay (days)',
          data: values,
          backgroundColor: colors,
          borderRadius: 4,
          barThickness: 18,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title(items) {
              const row = top[items[0].dataIndex];
              return row ? row.displayName : '';
            },
            label(ctx) {
              const row = top[ctx.dataIndex];
              const lines = [
                ` Avg Delay: ${ctx.parsed.x.toFixed(2)} days`,
                ` Orders: ${formatInteger(row.totalOrders)}`,
              ];
              if (row.skuCount !== null) {
                lines.push(` Catalog SKUs: ${formatInteger(row.skuCount)}`);
              }
              if (row.bulkySharePct !== null) {
                lines.push(` Bulky / Heavy SKUs: ${formatPercent(row.bulkySharePct, 1)}`);
              }
              return lines;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: PALETTE.grid },
          title: { display: true, text: 'Average Delay (days)' },
        },
        y: {
          grid: { display: false },
        },
      },
    },
  });
}

export function renderEtlPassChart(batchRows) {
  const labels = batchRows.map((b) => b.batchMonth);
  const passRates = batchRows.map((b) =>
    b.dqPassRatePct !== null ? Number(b.dqPassRatePct.toFixed(2)) : null
  );
  const colors = batchRows.map((b) =>
    b.status === 'success' ? PALETTE.teal : PALETTE.vermilion
  );

  return mountChart('etl-pass-chart', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'DQ Pass Rate (%)',
          data: passRates,
          backgroundColor: colors,
          borderRadius: 4,
          maxBarThickness: 36,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) {
              const row = batchRows[ctx.dataIndex];
              return [
                ` DQ Pass Rate: ${formatPercent(row.dqPassRatePct)}`,
                ` Status: ${row.status}`,
                ` Quarantined: ${formatInteger(row.rowsQuarantined)} / ${formatInteger(row.rowsBronze)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
        },
        y: {
          suggestedMin: 85,
          max: 100,
          grid: { color: PALETTE.grid },
          ticks: {
            callback: (val) => `${val}%`,
          },
        },
      },
    },
  });
}
