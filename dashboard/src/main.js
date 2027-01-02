import './style.css';
import {
  createReadOnlySupabaseClient,
  getSupabaseConfig,
  loadDashboardData,
} from './supabaseClient.js';
import {
  computeLateOrdersByState,
  computeMonthlySlaTrend,
  computeOverallKpis,
  computeSellerOriginStates,
  filterDailyRows,
  formatCurrencyBRL,
  formatInteger,
  formatNumber,
  formatPercent,
  getBatchHistory,
  getCategoryDelays,
  getWorstSellers,
} from './metrics.js';
import {
  renderCategoryDelayChart,
  renderEtlPassChart,
  renderMonthlyTrendChart,
  renderStateLateChart,
} from './charts.js';
import { buildSampleDashboardData } from './demoData.js';

const SELLERS_PAGE_SIZE = 15;

const state = {
  raw: null,
  selectedState: 'ALL',
  startMonth: '',
  endMonth: '',
  stateMetric: 'lateOrders',
  sellerMinOrders: 20,
  sellerState: 'ALL',
  sellerSearch: '',
  sellerPage: 1,
  categorySort: 'avg_delay_days',
  categorySearch: '',
};

const els = {
  connectionStatus: document.getElementById('connection-status'),
  connectionLabel: document.getElementById('connection-label'),
  refreshBtn: document.getElementById('refresh-btn'),
  noticePanel: document.getElementById('notice-panel'),
  loadingPanel: document.getElementById('loading-panel'),
  loadingDetail: document.getElementById('loading-detail'),
  dashboardRoot: document.getElementById('dashboard-root'),
  stateFilter: document.getElementById('state-filter'),
  startMonthFilter: document.getElementById('start-month-filter'),
  endMonthFilter: document.getElementById('end-month-filter'),
  resetFiltersBtn: document.getElementById('reset-filters-btn'),
  paginationSummary: document.getElementById('pagination-summary'),
  kpiTotalOrders: document.getElementById('kpi-total-orders'),
  kpiDeliveredOrders: document.getElementById('kpi-delivered-orders'),
  kpiOnTimePct: document.getElementById('kpi-on-time-pct'),
  kpiAvgDelivery: document.getElementById('kpi-avg-delivery'),
  kpiLateGmv: document.getElementById('kpi-late-gmv'),
  kpiLateCount: document.getElementById('kpi-late-count'),
  kpiDqPass: document.getElementById('kpi-dq-pass'),
  kpiDqMeta: document.getElementById('kpi-dq-meta'),
  stateCountBadge: document.getElementById('state-count-badge'),
  stateTableBody: document.getElementById('state-table-body'),
  sellerStateFilter: document.getElementById('seller-state-filter'),
  sellerMinOrders: document.getElementById('seller-min-orders'),
  sellerSearch: document.getElementById('seller-search'),
  sellerCountBadge: document.getElementById('seller-count-badge'),
  sellerOriginStrip: document.getElementById('seller-origin-strip'),
  sellersTableBody: document.getElementById('sellers-table-body'),
  sellerPageInfo: document.getElementById('seller-page-info'),
  sellerPrevBtn: document.getElementById('seller-prev-btn'),
  sellerNextBtn: document.getElementById('seller-next-btn'),
  categorySort: document.getElementById('category-sort'),
  categorySearch: document.getElementById('category-search'),
  categoryCountBadge: document.getElementById('category-count-badge'),
  categoryTableBody: document.getElementById('category-table-body'),
  batchCountBadge: document.getElementById('batch-count-badge'),
  etlTableBody: document.getElementById('etl-table-body'),
  footerTelemetry: document.getElementById('footer-telemetry'),
};

function setStatus(mode, text) {
  els.connectionStatus.dataset.state = mode;
  els.connectionLabel.textContent = text;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTimestamp(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function showSetupNotice() {
  els.loadingPanel.classList.add('hidden');
  els.dashboardRoot.classList.add('hidden');
  els.noticePanel.className = 'notice-panel';
  els.noticePanel.innerHTML = `
    <h2>Connect your Supabase project (read-only anon key)</h2>
    <p>
      Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in
      <code>dashboard/.env</code> (or the repository root <code>.env</code>), then restart the dev server.
      Only the public <code>anon</code> (publishable) key is used — never the <code>service_role</code> key or database password.
    </p>
    <p>
      Make sure <code>supabase_read_access.sql</code> has been executed in the Supabase SQL Editor so the
      <code>anon</code> role has read-only <code>SELECT</code> access to
      <code>mart_daily_sla_summary</code>, <code>mart_seller_performance</code>,
      <code>mart_category_delay_drivers</code>, <code>etl_run_metadata</code>,
      <code>dim_sellers</code> (city/state only), and <code>dim_products</code>.
      <code>fact_order_sla</code>, <code>fact_order_items</code>, and <code>dim_customers</code> (PII) remain private.
    </p>
    <pre>VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-or-publishable-key</pre>
    <div class="notice-actions">
      <button id="load-sample-btn" class="btn btn-primary" type="button">
        Preview with sample data
      </button>
    </div>
  `;
  const btn = document.getElementById('load-sample-btn');
  if (btn) {
    btn.addEventListener('click', () => loadSampleData());
  }
  setStatus('idle', 'Supabase env not set');
}

function showErrorNotice(message) {
  els.loadingPanel.classList.add('hidden');
  els.dashboardRoot.classList.add('hidden');
  els.noticePanel.className = 'notice-panel notice-panel--error';
  els.noticePanel.innerHTML = `
    <h2>Unable to read from Supabase</h2>
    <p>${escapeHtml(message)}</p>
    <p>
      Confirm that <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> are valid and that
      <code>supabase_read_access.sql</code> has granted <code>SELECT</code> on the Gold/audit tables to <code>anon</code>.
    </p>
    <div class="notice-actions">
      <button id="retry-live-btn" class="btn btn-primary" type="button">Retry</button>
      <button id="fallback-sample-btn" class="btn btn-secondary" type="button">
        Preview with sample data
      </button>
    </div>
  `;
  document.getElementById('retry-live-btn')?.addEventListener('click', () => initDataLoad());
  document.getElementById('fallback-sample-btn')?.addEventListener('click', () => loadSampleData());
  setStatus('error', 'Connection error');
}

function showSampleBanner() {
  els.noticePanel.className = 'notice-panel notice-panel--sample';
  els.noticePanel.innerHTML = `
    <p>
      <strong>Sample preview mode:</strong> showing local fixture-style data because
      <code>VITE_SUPABASE_URL</code> / <code>VITE_SUPABASE_ANON_KEY</code> are not set.
    </p>
    <button id="back-to-setup-btn" class="btn btn-secondary btn-sm" type="button">
      Setup instructions
    </button>
  `;
  document.getElementById('back-to-setup-btn')?.addEventListener('click', () => showSetupNotice());
}

function showWarningsBanner(warnings = []) {
  if (!warnings.length) {
    els.noticePanel.classList.add('hidden');
    return;
  }
  els.noticePanel.className = 'notice-panel notice-panel--sample';
  els.noticePanel.innerHTML = `
    <p>
      <strong>Dimension enrichment partial:</strong> ${escapeHtml(warnings[0])}
    </p>
  `;
}

function populateFilters(dailyRows, dimSellers = []) {
  const states = Array.from(
    new Set(dailyRows.map((r) => r.customer_state).filter(Boolean))
  ).sort();
  const months = Array.from(
    new Set(
      dailyRows
        .map((r) => (typeof r.purchase_date === 'string' ? r.purchase_date.slice(0, 7) : ''))
        .filter(Boolean)
    )
  ).sort();

  els.stateFilter.innerHTML =
    '<option value="ALL">All states</option>' +
    states.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');

  const monthOptions = months
    .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
    .join('');

  els.startMonthFilter.innerHTML = `<option value="">Earliest</option>${monthOptions}`;
  els.endMonthFilter.innerHTML = `<option value="">Latest</option>${monthOptions}`;

  els.stateFilter.value = state.selectedState;
  els.startMonthFilter.value = state.startMonth;
  els.endMonthFilter.value = state.endMonth;

  const sellerStates = Array.from(
    new Set(
      dimSellers
        .map((s) => (s.state ? String(s.state).trim().toUpperCase() : ''))
        .filter(Boolean)
    )
  ).sort();

  els.sellerStateFilter.innerHTML =
    '<option value="ALL">All origin states</option>' +
    sellerStates
      .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
      .join('');
  els.sellerStateFilter.value = state.sellerState;
  els.sellerStateFilter.disabled = sellerStates.length === 0;
}

function renderKpisAndDailySections() {
  const { dailySla, etlRuns } = state.raw;

  const filteredDaily = filterDailyRows(dailySla, {
    state: state.selectedState,
    startMonth: state.startMonth,
    endMonth: state.endMonth,
  });

  // State breakdown uses date range only so you can still compare states while one is selected.
  const dateFilteredDaily = filterDailyRows(dailySla, {
    state: 'ALL',
    startMonth: state.startMonth,
    endMonth: state.endMonth,
  });

  const kpis = computeOverallKpis(filteredDaily);
  const byState = computeLateOrdersByState(dateFilteredDaily);
  const monthlyTrend = computeMonthlySlaTrend(filteredDaily);
  const batches = getBatchHistory(etlRuns);
  const latestBatch = batches[batches.length - 1] || null;

  els.kpiTotalOrders.textContent = formatInteger(kpis.totalOrders);
  els.kpiDeliveredOrders.textContent = `${formatInteger(kpis.deliveredOrders)} delivered orders`;

  els.kpiOnTimePct.textContent = formatPercent(kpis.onTimePct);
  els.kpiAvgDelivery.textContent =
    kpis.avgDeliveryDays !== null
      ? `Weighted by delivered_orders · ${formatNumber(kpis.avgDeliveryDays, 1)}d avg`
      : 'Weighted by delivered_orders';

  els.kpiLateGmv.textContent = formatCurrencyBRL(kpis.lateOrderGmv);
  els.kpiLateCount.textContent = `${formatInteger(kpis.lateOrders)} estimated late orders`;

  if (latestBatch) {
    els.kpiDqPass.textContent = formatPercent(latestBatch.dqPassRatePct);
    els.kpiDqMeta.textContent = `${latestBatch.batchMonth} · ${latestBatch.status} (${batches.length} batches)`;
  } else {
    els.kpiDqPass.textContent = '—';
    els.kpiDqMeta.textContent = 'No ETL batches found';
  }

  renderMonthlyTrendChart(monthlyTrend);
  renderStateLateChart(byState, state.stateMetric, state.selectedState);

  els.stateCountBadge.textContent = `${byState.length} states`;
  if (byState.length === 0) {
    els.stateTableBody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">No state rows match the current filter.</td></tr>';
  } else {
    els.stateTableBody.innerHTML = byState
      .map((row) => {
        const isSelected = state.selectedState === row.state;
        return `
          <tr class="clickable ${isSelected ? 'selected-row' : ''}" data-state="${escapeHtml(row.state)}">
            <td><strong>${escapeHtml(row.state)}</strong></td>
            <td class="num">${formatInteger(row.totalOrders)}</td>
            <td class="num">${formatInteger(row.deliveredOrders)}</td>
            <td class="num">${formatInteger(row.lateOrders)}</td>
            <td class="num">${formatPercent(row.lateRatePct)}</td>
            <td class="num">${formatPercent(row.onTimePct)}</td>
            <td class="num">${formatCurrencyBRL(row.lateOrderGmv)}</td>
          </tr>
        `;
      })
      .join('');
  }
}

function renderSellersSection() {
  const dimSellers = state.raw.dimSellers || [];
  const originStates = computeSellerOriginStates(state.raw.sellers, dimSellers, {
    minOrders: state.sellerMinOrders,
  });

  if (originStates.length > 0) {
    els.sellerOriginStrip.classList.remove('hidden');
    els.sellerOriginStrip.innerHTML =
      '<span class="origin-strip-label">Origin states:</span>' +
      originStates
        .slice(0, 8)
        .map((st) => {
          const active = state.sellerState === st.state ? 'active' : '';
          return `
            <button
              type="button"
              class="origin-chip ${active}"
              data-origin-state="${escapeHtml(st.state)}"
              title="${st.sellerCount} sellers · ${formatInteger(st.totalOrders)} orders"
            >
              <strong>${escapeHtml(st.state)}</strong>
              <span class="origin-chip-rate">${formatPercent(st.weightedLateRatePct, 1)}</span>
              <span>(${st.sellerCount})</span>
            </button>
          `;
        })
        .join('');
  } else {
    els.sellerOriginStrip.classList.add('hidden');
    els.sellerOriginStrip.innerHTML = '';
  }

  const sellers = getWorstSellers(state.raw.sellers, {
    minOrders: state.sellerMinOrders,
    sellerState: state.sellerState,
    search: state.sellerSearch,
    dimSellers,
  });

  els.sellerCountBadge.textContent = `${formatInteger(sellers.length)} sellers`;

  const totalPages = Math.max(1, Math.ceil(sellers.length / SELLERS_PAGE_SIZE));
  if (state.sellerPage > totalPages) state.sellerPage = totalPages;

  const start = (state.sellerPage - 1) * SELLERS_PAGE_SIZE;
  const slice = sellers.slice(start, start + SELLERS_PAGE_SIZE);

  if (slice.length === 0) {
    els.sellersTableBody.innerHTML =
      '<tr><td colspan="8" class="empty-cell">No sellers match the current criteria.</td></tr>';
  } else {
    els.sellersTableBody.innerHTML = slice
      .map((s, idx) => {
        const rank = start + idx + 1;
        const rate = s.lateDeliveryRatePct ?? 0;
        const barWidth = Math.min(100, Math.max(2, rate));
        const fillClass =
          rate >= 20 ? 'rate-fill' : rate >= 10 ? 'rate-fill rate-fill--warn' : 'rate-fill rate-fill--ok';
        const shortId = s.sellerId.length > 14 ? `${s.sellerId.slice(0, 12)}…` : s.sellerId;
        return `
          <tr>
            <td class="num mono">${rank}</td>
            <td>
              <button
                type="button"
                class="seller-id-btn"
                data-copy="${escapeHtml(s.sellerId)}"
                title="Click to copy full seller_id: ${escapeHtml(s.sellerId)}"
              >${escapeHtml(shortId)}</button>
            </td>
            <td>${escapeHtml(s.originLabel)}</td>
            <td class="num">${formatInteger(s.totalOrders)}</td>
            <td>
              <div class="rate-cell">
                <div class="rate-track">
                  <div class="${fillClass}" style="width: ${barWidth.toFixed(1)}%"></div>
                </div>
                <span class="rate-text">${formatPercent(s.lateDeliveryRatePct)}</span>
              </div>
            </td>
            <td class="num">${s.avgDaysToCarrier !== null ? `${formatNumber(s.avgDaysToCarrier, 2)} d` : '—'}</td>
            <td class="num">${s.avgReviewScore !== null ? `${formatNumber(s.avgReviewScore, 2)} / 5` : '—'}</td>
            <td class="num">${formatPercent(s.cancellationRatePct)}</td>
          </tr>
        `;
      })
      .join('');
  }

  const end = Math.min(start + slice.length, sellers.length);
  els.sellerPageInfo.textContent =
    sellers.length > 0
      ? `Showing ${start + 1}–${end} of ${formatInteger(sellers.length)} sellers (min ${state.sellerMinOrders} orders)`
      : 'Showing 0 sellers';

  els.sellerPrevBtn.disabled = state.sellerPage <= 1;
  els.sellerNextBtn.disabled = state.sellerPage >= totalPages;
}

function renderCategoriesSection() {
  const categories = getCategoryDelays(state.raw.categories, {
    sortBy: state.categorySort,
    sortDir: 'desc',
    search: state.categorySearch,
    dimProducts: state.raw.dimProducts || [],
  });

  els.categoryCountBadge.textContent = `${formatInteger(categories.length)} categories`;
  renderCategoryDelayChart(categories);

  if (categories.length === 0) {
    els.categoryTableBody.innerHTML =
      '<tr><td colspan="8" class="empty-cell">No categories match your search.</td></tr>';
  } else {
    els.categoryTableBody.innerHTML = categories
      .map(
        (c) => `
          <tr>
            <td title="${escapeHtml(c.category)}">${escapeHtml(c.displayName)}</td>
            <td class="num"><strong>${c.avgDelayDays !== null ? formatNumber(c.avgDelayDays, 2) : '—'}</strong></td>
            <td class="num">${formatInteger(c.totalOrders)}</td>
            <td class="num">${formatInteger(c.skuCount)}</td>
            <td class="num">${formatPercent(c.bulkySharePct, 1)}</td>
            <td class="num">${formatPercent(c.freightToPricePct)}</td>
            <td class="num">${formatInteger(c.avgWeightG)}</td>
            <td class="num">${formatInteger(c.avgVolumeCm3)}</td>
          </tr>
        `
      )
      .join('');
  }
}

function renderEtlSection() {
  const batches = getBatchHistory(state.raw.etlRuns);
  els.batchCountBadge.textContent = `${formatInteger(batches.length)} batches`;
  renderEtlPassChart(batches);

  if (batches.length === 0) {
    els.etlTableBody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">No ETL runs found in etl_run_metadata.</td></tr>';
    return;
  }

  const newestFirst = [...batches].reverse();
  els.etlTableBody.innerHTML = newestFirst
    .map((b) => {
      const badgeClass =
        b.status === 'success'
          ? 'badge badge--success'
          : b.status === 'failed'
            ? 'badge badge--failed'
            : 'badge badge--other';
      return `
        <tr>
          <td class="mono"><strong>${escapeHtml(b.batchMonth)}</strong></td>
          <td><span class="${badgeClass}">${escapeHtml(b.status)}</span></td>
          <td class="num mono">${formatPercent(b.dqPassRatePct)}</td>
          <td class="num">${formatInteger(b.rowsBronze)}</td>
          <td class="num">${formatInteger(b.rowsQuarantined)}</td>
          <td class="num">${formatInteger(b.rowsGold)}</td>
          <td class="mono">${escapeHtml(formatTimestamp(b.completedAt))}</td>
        </tr>
      `;
    })
    .join('');
}

function renderAll() {
  if (!state.raw) return;
  const { meta } = state.raw;
  els.paginationSummary.textContent = `${formatInteger(meta.totalRows)} rows · ${meta.totalPages} pages`;
  els.footerTelemetry.textContent = `Loaded ${formatInteger(meta.totalRows)} rows across ${meta.totalPages} PostgREST pages in ${meta.elapsedMs} ms`;

  renderKpisAndDailySections();
  renderSellersSection();
  renderCategoriesSection();
  renderEtlSection();
}

function loadSampleData() {
  state.raw = buildSampleDashboardData();
  state.selectedState = 'ALL';
  state.startMonth = '';
  state.endMonth = '';
  state.sellerState = 'ALL';
  state.sellerPage = 1;

  els.loadingPanel.classList.add('hidden');
  els.dashboardRoot.classList.remove('hidden');
  showSampleBanner();
  setStatus('sample', 'Sample preview');
  populateFilters(state.raw.dailySla, state.raw.dimSellers);
  renderAll();
}

async function initDataLoad() {
  const config = getSupabaseConfig();
  if (!config.configured) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1') {
      loadSampleData();
    } else {
      showSetupNotice();
    }
    return;
  }

  els.noticePanel.classList.add('hidden');
  els.dashboardRoot.classList.add('hidden');
  els.loadingPanel.classList.remove('hidden');
  setStatus('idle', 'Fetching Supabase…');

  try {
    const client = createReadOnlySupabaseClient(config);
    const data = await loadDashboardData(client, {
      onProgress({ table, pagesFetched, rowsLoaded }) {
        els.loadingDetail.textContent = `Reading ${table} · page ${pagesFetched} (${formatInteger(rowsLoaded)} rows)`;
      },
    });
    state.raw = data;
    state.sellerState = 'ALL';
    state.sellerPage = 1;

    els.loadingPanel.classList.add('hidden');
    els.dashboardRoot.classList.remove('hidden');
    showWarningsBanner(data.meta.warnings);
    setStatus('live', 'Supabase · anon');
    populateFilters(data.dailySla, data.dimSellers);
    renderAll();
  } catch (err) {
    showErrorNotice(err instanceof Error ? err.message : String(err));
  }
}

function bindEvents() {
  els.refreshBtn.addEventListener('click', () => {
    if (state.raw?.meta?.source === 'sample' && !getSupabaseConfig().configured) {
      loadSampleData();
    } else {
      initDataLoad();
    }
  });

  els.stateFilter.addEventListener('change', (e) => {
    state.selectedState = e.target.value;
    renderKpisAndDailySections();
  });

  els.startMonthFilter.addEventListener('change', (e) => {
    state.startMonth = e.target.value;
    renderKpisAndDailySections();
  });

  els.endMonthFilter.addEventListener('change', (e) => {
    state.endMonth = e.target.value;
    renderKpisAndDailySections();
  });

  els.resetFiltersBtn.addEventListener('click', () => {
    state.selectedState = 'ALL';
    state.startMonth = '';
    state.endMonth = '';
    els.stateFilter.value = 'ALL';
    els.startMonthFilter.value = '';
    els.endMonthFilter.value = '';
    renderKpisAndDailySections();
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.stateMetric = btn.dataset.metric;
      renderKpisAndDailySections();
    });
  });

  els.stateTableBody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-state]');
    if (!tr) return;
    const clicked = tr.dataset.state;
    state.selectedState = state.selectedState === clicked ? 'ALL' : clicked;
    els.stateFilter.value = state.selectedState;
    renderKpisAndDailySections();
  });

  els.sellerStateFilter.addEventListener('change', (e) => {
    state.sellerState = e.target.value;
    state.sellerPage = 1;
    renderSellersSection();
  });

  els.sellerOriginStrip.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-origin-state]');
    if (!btn) return;
    const clicked = btn.dataset.originState;
    state.sellerState = state.sellerState === clicked ? 'ALL' : clicked;
    els.sellerStateFilter.value = state.sellerState;
    state.sellerPage = 1;
    renderSellersSection();
  });

  els.sellerMinOrders.addEventListener('change', (e) => {
    state.sellerMinOrders = Math.max(20, Number(e.target.value) || 20);
    state.sellerPage = 1;
    renderSellersSection();
  });

  els.sellerSearch.addEventListener('input', (e) => {
    state.sellerSearch = e.target.value;
    state.sellerPage = 1;
    renderSellersSection();
  });

  els.sellerPrevBtn.addEventListener('click', () => {
    if (state.sellerPage > 1) {
      state.sellerPage -= 1;
      renderSellersSection();
    }
  });

  els.sellerNextBtn.addEventListener('click', () => {
    state.sellerPage += 1;
    renderSellersSection();
  });

  els.sellersTableBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-copy]');
    if (!btn) return;
    const fullId = btn.dataset.copy;
    try {
      await navigator.clipboard.writeText(fullId);
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1100);
    } catch {
      // Clipboard unavailable in insecure context; ignore gracefully.
    }
  });

  els.categorySort.addEventListener('change', (e) => {
    state.categorySort = e.target.value;
    renderCategoriesSection();
  });

  els.categorySearch.addEventListener('input', (e) => {
    state.categorySearch = e.target.value;
    renderCategoriesSection();
  });
}

bindEvents();
initDataLoad();
