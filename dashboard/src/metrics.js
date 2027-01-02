/**
 * Pure aggregation and formatting helpers for the Olist SLA dashboard.
 * All formulas match the Gold mart definitions in `src/build_warehouse.py`.
 */

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Filter `mart_daily_sla_summary` rows by optional state and YYYY-MM bounds.
 */
export function filterDailyRows(rows, { state = 'ALL', startMonth = '', endMonth = '' } = {}) {
  return rows.filter((row) => {
    if (state && state !== 'ALL' && row.customer_state !== state) {
      return false;
    }
    const month = typeof row.purchase_date === 'string' ? row.purchase_date.slice(0, 7) : '';
    if (startMonth && month && month < startMonth) return false;
    if (endMonth && month && month > endMonth) return false;
    return true;
  });
}

/**
 * Compute headline SLA KPIs from `mart_daily_sla_summary`.
 * On-time % is strictly weighted by `delivered_orders`:
 *   SUM(on_time_pct * delivered_orders) / SUM(delivered_orders)
 */
export function computeOverallKpis(dailyRows) {
  let totalOrders = 0;
  let deliveredOrders = 0;
  let weightedOnTimeSum = 0;
  let weightedOnTimeWeight = 0;
  let weightedDeliveryDaysSum = 0;
  let weightedDeliveryDaysWeight = 0;
  let lateOrderGmv = 0;
  let lateOrdersExact = 0;

  for (const row of dailyRows) {
    const orders = toNum(row.total_orders) ?? 0;
    const delivered = toNum(row.delivered_orders) ?? 0;
    const onTimePct = toNum(row.on_time_pct);
    const avgDays = toNum(row.avg_delivery_days);
    const lateGmv = toNum(row.late_order_gmv) ?? 0;

    totalOrders += orders;
    deliveredOrders += delivered;
    lateOrderGmv += lateGmv;

    if (delivered > 0 && onTimePct !== null) {
      weightedOnTimeSum += onTimePct * delivered;
      weightedOnTimeWeight += delivered;
      lateOrdersExact += delivered * (1 - onTimePct / 100);
    }

    if (delivered > 0 && avgDays !== null) {
      weightedDeliveryDaysSum += avgDays * delivered;
      weightedDeliveryDaysWeight += delivered;
    }
  }

  const onTimePct =
    weightedOnTimeWeight > 0 ? weightedOnTimeSum / weightedOnTimeWeight : null;
  const avgDeliveryDays =
    weightedDeliveryDaysWeight > 0
      ? weightedDeliveryDaysSum / weightedDeliveryDaysWeight
      : null;

  return {
    totalOrders,
    deliveredOrders,
    onTimePct,
    avgDeliveryDays,
    lateOrderGmv,
    lateOrders: Math.round(lateOrdersExact),
  };
}

/**
 * Aggregate late orders, late rate, and late GMV by `customer_state`.
 */
export function computeLateOrdersByState(dailyRows) {
  const byState = new Map();

  for (const row of dailyRows) {
    const state = row.customer_state || 'Unknown';
    let acc = byState.get(state);
    if (!acc) {
      acc = {
        state,
        totalOrders: 0,
        deliveredOrders: 0,
        weightedOnTimeSum: 0,
        weightedOnTimeWeight: 0,
        lateOrdersExact: 0,
        lateOrderGmv: 0,
      };
      byState.set(state, acc);
    }

    const orders = toNum(row.total_orders) ?? 0;
    const delivered = toNum(row.delivered_orders) ?? 0;
    const onTimePct = toNum(row.on_time_pct);
    const lateGmv = toNum(row.late_order_gmv) ?? 0;

    acc.totalOrders += orders;
    acc.deliveredOrders += delivered;
    acc.lateOrderGmv += lateGmv;

    if (delivered > 0 && onTimePct !== null) {
      acc.weightedOnTimeSum += onTimePct * delivered;
      acc.weightedOnTimeWeight += delivered;
      acc.lateOrdersExact += delivered * (1 - onTimePct / 100);
    }
  }

  return Array.from(byState.values())
    .map((acc) => {
      const onTimePct =
        acc.weightedOnTimeWeight > 0
          ? acc.weightedOnTimeSum / acc.weightedOnTimeWeight
          : null;
      const lateRatePct = onTimePct !== null ? Math.max(0, 100 - onTimePct) : null;
      return {
        state: acc.state,
        totalOrders: acc.totalOrders,
        deliveredOrders: acc.deliveredOrders,
        lateOrders: Math.round(acc.lateOrdersExact),
        lateOrdersExact: acc.lateOrdersExact,
        onTimePct,
        lateRatePct,
        lateOrderGmv: acc.lateOrderGmv,
      };
    })
    .sort((a, b) => b.lateOrders - a.lateOrders || b.lateOrderGmv - a.lateOrderGmv);
}

/**
 * Monthly SLA trend aggregated from `mart_daily_sla_summary`, weighted by `delivered_orders`.
 */
export function computeMonthlySlaTrend(dailyRows) {
  const byMonth = new Map();

  for (const row of dailyRows) {
    const month = typeof row.purchase_date === 'string' ? row.purchase_date.slice(0, 7) : '';
    if (!month) continue;

    let acc = byMonth.get(month);
    if (!acc) {
      acc = {
        month,
        totalOrders: 0,
        deliveredOrders: 0,
        weightedOnTimeSum: 0,
        weightedOnTimeWeight: 0,
        lateOrdersExact: 0,
        lateOrderGmv: 0,
      };
      byMonth.set(month, acc);
    }

    const orders = toNum(row.total_orders) ?? 0;
    const delivered = toNum(row.delivered_orders) ?? 0;
    const onTimePct = toNum(row.on_time_pct);
    const lateGmv = toNum(row.late_order_gmv) ?? 0;

    acc.totalOrders += orders;
    acc.deliveredOrders += delivered;
    acc.lateOrderGmv += lateGmv;

    if (delivered > 0 && onTimePct !== null) {
      acc.weightedOnTimeSum += onTimePct * delivered;
      acc.weightedOnTimeWeight += delivered;
      acc.lateOrdersExact += delivered * (1 - onTimePct / 100);
    }
  }

  return Array.from(byMonth.values())
    .map((acc) => ({
      month: acc.month,
      totalOrders: acc.totalOrders,
      deliveredOrders: acc.deliveredOrders,
      onTimePct:
        acc.weightedOnTimeWeight > 0
          ? acc.weightedOnTimeSum / acc.weightedOnTimeWeight
          : null,
      lateOrders: Math.round(acc.lateOrdersExact),
      lateOrderGmv: acc.lateOrderGmv,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Filter sellers with at least `minOrders` (default 20) and sort worst-first
 * by `late_delivery_rate` descending, breaking ties by `total_orders` descending.
 */
export function getWorstSellers(sellerRows, { minOrders = 20, search = '' } = {}) {
  const threshold = Math.max(20, Number(minOrders) || 20);
  const query = search.trim().toLowerCase();

  return sellerRows
    .map((row) => {
      const totalOrders = toNum(row.total_orders) ?? 0;
      const lateRate = toNum(row.late_delivery_rate);
      const cancelRate = toNum(row.cancellation_rate);
      return {
        sellerId: String(row.seller_id ?? ''),
        totalOrders,
        avgDaysToCarrier: toNum(row.avg_days_to_carrier),
        lateDeliveryRatePct: lateRate !== null ? lateRate * 100 : null,
        avgReviewScore: toNum(row.avg_review_score),
        cancellationRatePct: cancelRate !== null ? cancelRate * 100 : null,
      };
    })
    .filter((s) => s.totalOrders >= threshold)
    .filter((s) => (!query ? true : s.sellerId.toLowerCase().includes(query)))
    .sort((a, b) => {
      const rateDiff = (b.lateDeliveryRatePct ?? -1) - (a.lateDeliveryRatePct ?? -1);
      if (rateDiff !== 0) return rateDiff;
      return b.totalOrders - a.totalOrders;
    });
}

/**
 * Prepare and sort `mart_category_delay_drivers` rows.
 */
export function getCategoryDelays(
  categoryRows,
  { sortBy = 'avg_delay_days', sortDir = 'desc', search = '', minOrders = 0 } = {}
) {
  const query = search.trim().toLowerCase();
  const min = Number(minOrders) || 0;

  const normalized = categoryRows
    .map((row) => {
      const rawCategory = String(row.category || 'unknown');
      const freightRatio = toNum(row.freight_to_price);
      return {
        category: rawCategory,
        displayName: formatCategoryName(rawCategory),
        totalOrders: toNum(row.total_orders) ?? 0,
        freightToPricePct: freightRatio !== null ? freightRatio * 100 : null,
        avgWeightG: toNum(row.avg_weight_g),
        avgVolumeCm3: toNum(row.avg_volume_cm3),
        avgDelayDays: toNum(row.avg_delay_days),
      };
    })
    .filter((c) => c.totalOrders >= min)
    .filter((c) =>
      !query
        ? true
        : c.category.toLowerCase().includes(query) ||
          c.displayName.toLowerCase().includes(query)
    );

  const dir = sortDir === 'asc' ? 1 : -1;
  const fieldMap = {
    avg_delay_days: 'avgDelayDays',
    total_orders: 'totalOrders',
    freight_to_price: 'freightToPricePct',
    avg_weight_g: 'avgWeightG',
    avg_volume_cm3: 'avgVolumeCm3',
  };
  const key = fieldMap[sortBy] || 'avgDelayDays';

  return normalized.sort((a, b) => {
    const av = a[key] ?? -Infinity;
    const bv = b[key] ?? -Infinity;
    if (av !== bv) return (av - bv) * dir;
    return b.totalOrders - a.totalOrders;
  });
}

/**
 * Normalize `etl_run_metadata` rows for batch month pass rate & status tracking.
 * `dq_pass_rate` in `build_warehouse.py` is stored as a 0..1 ratio (`valid / total`).
 */
export function getBatchHistory(etlRows) {
  return etlRows
    .map((row) => {
      const rawRate = toNum(row.dq_pass_rate);
      const passRatePct =
        rawRate === null ? null : rawRate <= 1 ? rawRate * 100 : rawRate;
      return {
        runId: String(row.run_id ?? ''),
        batchMonth: String(row.batch_month ?? ''),
        rowsBronze: toNum(row.rows_bronze) ?? 0,
        rowsQuarantined: toNum(row.rows_quarantined) ?? 0,
        rowsGold: toNum(row.rows_gold) ?? 0,
        dqPassRatePct: passRatePct,
        status: String(row.status || 'unknown').toLowerCase(),
        completedAt: row.completed_at || null,
      };
    })
    .sort((a, b) => a.batchMonth.localeCompare(b.batchMonth) || a.runId.localeCompare(b.runId));
}

export function formatCategoryName(slug) {
  if (!slug) return 'Unknown';
  return slug
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatInteger(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number(value));
}

export function formatPercent(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function formatCurrencyBRL(value, { compact = false } = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'BRL',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 2,
  }).format(Number(value));
}

export function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(value));
}
