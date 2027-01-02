import { describe, expect, it } from 'vitest';
import {
  assertPublishableKey,
  fetchAllRows,
  loadDashboardData,
} from '../src/supabaseClient.js';
import {
  computeLateOrdersByState,
  computeOverallKpis,
  computeSellerOriginStates,
  getBatchHistory,
  getCategoryDelays,
  getWorstSellers,
} from '../src/metrics.js';

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

function createMockSupabaseClient(tables, { failingTables = new Set() } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      let selected = '';
      let orderSpecs = [];
      const builder = {
        select(cols) {
          selected = cols;
          return builder;
        },
        order(column, { ascending = true } = {}) {
          orderSpecs.push({ column, ascending });
          return builder;
        },
        async range(from, to) {
          calls.push({ table, selected, from, to, orderSpecs: [...orderSpecs] });
          if (failingTables.has(table)) {
            return { data: null, error: { message: `permission denied for table ${table}` } };
          }
          const all = [...(tables[table] || [])];
          all.sort((a, b) => {
            for (const { column, ascending } of orderSpecs) {
              if (a[column] < b[column]) return ascending ? -1 : 1;
              if (a[column] > b[column]) return ascending ? 1 : -1;
            }
            return 0;
          });
          return { data: all.slice(from, to + 1), error: null };
        },
      };
      return builder;
    },
  };
}

describe('Supabase read-only & non-PII security guardrails', () => {
  it('accepts anon JWT and publishable keys', () => {
    const anonJwt = makeJwt({ role: 'anon', iss: 'supabase' });
    expect(() => assertPublishableKey(anonJwt)).not.toThrow();
    expect(() => assertPublishableKey('sb_publishable_abc123')).not.toThrow();
  });

  it('rejects service_role JWT and secret keys', () => {
    const serviceJwt = makeJwt({ role: 'service_role', iss: 'supabase' });
    expect(() => assertPublishableKey(serviceJwt)).toThrow(/service_role/i);
    expect(() => assertPublishableKey('sb_secret_abc123')).toThrow(/secret key/i);
  });

  it('blocks reading private fact tables and PII dim_customers table', async () => {
    const mockClient = createMockSupabaseClient({});
    for (const privateTable of ['fact_order_sla', 'fact_order_items', 'dim_customers']) {
      await expect(fetchAllRows(mockClient, privateTable)).rejects.toThrow(
        /not in the read-only allowlist/i
      );
    }
  });

  it('omits zip_code_prefix when reading dim_sellers', async () => {
    const client = createMockSupabaseClient({
      dim_sellers: [{ seller_id: 's1', city: 'sao paulo', state: 'SP' }],
    });
    await fetchAllRows(client, 'dim_sellers');
    expect(client.calls[0].selected).toBe('seller_id,city,state');
    expect(client.calls[0].selected).not.toContain('zip');
  });
});

describe('Pagination beyond Supabase row limit', () => {
  it('pages through 2,500 rows with pageSize 1,000 without losing rows', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({
      purchase_date: `2018-01-${String((i % 28) + 1).padStart(2, '0')}`,
      customer_state: `S${String(i).padStart(4, '0')}`,
      total_orders: 1,
      delivered_orders: 1,
      on_time_pct: 90,
      avg_delivery_days: 10,
      late_order_gmv: 10,
    }));
    const client = createMockSupabaseClient({ mart_daily_sla_summary: rows });

    const result = await fetchAllRows(client, 'mart_daily_sla_summary', { pageSize: 1000 });
    expect(result.rows).toHaveLength(2500);
    expect(result.pagesFetched).toBe(3);
    expect(client.calls.map((c) => [c.from, c.to])).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('handles exact page-size multiples cleanly (2,000 rows)', async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => ({
      product_id: `prod_${String(i).padStart(4, '0')}`,
      category: 'audio',
      weight_g: 500,
      length_cm: 20,
      height_cm: 10,
      width_cm: 15,
    }));
    const client = createMockSupabaseClient({ dim_products: rows });

    const result = await fetchAllRows(client, 'dim_products', { pageSize: 1000 });
    expect(result.rows).toHaveLength(2000);
    expect(result.pagesFetched).toBe(3);
  });

  it('loads all 4 core tables plus non-PII dimensions in parallel', async () => {
    const client = createMockSupabaseClient({
      mart_daily_sla_summary: [{ purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 10, delivered_orders: 10, on_time_pct: 90, avg_delivery_days: 8, late_order_gmv: 100 }],
      mart_seller_performance: [{ seller_id: 's1', total_orders: 25, avg_days_to_carrier: 2, late_delivery_rate: 0.2, avg_review_score: 4, cancellation_rate: 0 }],
      mart_category_delay_drivers: [{ category: 'audio', total_orders: 50, freight_to_price: 0.15, avg_weight_g: 500, avg_volume_cm3: 2000, avg_delay_days: 1.5 }],
      etl_run_metadata: [{ run_id: '2018-01', batch_month: '2018-01', rows_bronze: 1000, rows_quarantined: 50, rows_gold: 200, dq_pass_rate: 0.95, status: 'success', completed_at: '2026-01-01T00:00:00Z' }],
      dim_sellers: [{ seller_id: 's1', city: 'sao paulo', state: 'SP' }],
      dim_products: [{ product_id: 'p1', category: 'audio', weight_g: 500, length_cm: 20, height_cm: 10, width_cm: 15 }],
    });

    const loaded = await loadDashboardData(client, { pageSize: 1000 });
    expect(loaded.meta.totalRows).toBe(6);
    expect(loaded.meta.totalPages).toBe(6);
    expect(loaded.meta.warnings).toEqual([]);
  });

  it('degrades gracefully if dimension grants have not yet been applied', async () => {
    const client = createMockSupabaseClient(
      {
        mart_daily_sla_summary: [{ purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 10, delivered_orders: 10, on_time_pct: 90, avg_delivery_days: 8, late_order_gmv: 100 }],
        mart_seller_performance: [{ seller_id: 's1', total_orders: 25, avg_days_to_carrier: 2, late_delivery_rate: 0.2, avg_review_score: 4, cancellation_rate: 0 }],
        mart_category_delay_drivers: [{ category: 'audio', total_orders: 50, freight_to_price: 0.15, avg_weight_g: 500, avg_volume_cm3: 2000, avg_delay_days: 1.5 }],
        etl_run_metadata: [{ run_id: '2018-01', batch_month: '2018-01', rows_bronze: 1000, rows_quarantined: 50, rows_gold: 200, dq_pass_rate: 0.95, status: 'success', completed_at: '2026-01-01T00:00:00Z' }],
      },
      { failingTables: new Set(['dim_sellers', 'dim_products']) }
    );

    const loaded = await loadDashboardData(client, { pageSize: 1000 });
    expect(loaded.dailySla).toHaveLength(1);
    expect(loaded.dimSellers).toEqual([]);
    expect(loaded.dimProducts).toEqual([]);
    expect(loaded.meta.warnings).toHaveLength(2);
  });
});

describe('Dashboard metric calculations & dimension enrichment', () => {
  it('computes on-time % weighted by delivered_orders (not unweighted mean)', () => {
    const daily = [
      { purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 105, delivered_orders: 100, on_time_pct: 90, avg_delivery_days: 8, late_order_gmv: 1500 },
      { purchase_date: '2018-01-01', customer_state: 'RJ', total_orders: 12, delivered_orders: 10, on_time_pct: 50, avg_delivery_days: 19, late_order_gmv: 900 },
      { purchase_date: '2018-01-02', customer_state: 'AC', total_orders: 3, delivered_orders: 0, on_time_pct: null, avg_delivery_days: null, late_order_gmv: 0 },
    ];

    const kpis = computeOverallKpis(daily);
    expect(kpis.totalOrders).toBe(120);
    expect(kpis.deliveredOrders).toBe(110);
    expect(kpis.onTimePct).toBeCloseTo(9500 / 110, 4);
    expect(kpis.lateOrderGmv).toBe(2400);
    expect(kpis.lateOrders).toBe(15);
  });

  it('aggregates late orders by state sorted descending', () => {
    const daily = [
      { purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 100, delivered_orders: 100, on_time_pct: 95, late_order_gmv: 500 },
      { purchase_date: '2018-01-01', customer_state: 'RJ', total_orders: 50, delivered_orders: 50, on_time_pct: 80, late_order_gmv: 1200 },
      { purchase_date: '2018-01-02', customer_state: 'SP', total_orders: 100, delivered_orders: 100, on_time_pct: 92, late_order_gmv: 800 },
    ];

    const states = computeLateOrdersByState(daily);
    expect(states[0].state).toBe('SP');
    expect(states[0].lateOrders).toBe(13);
    expect(states[0].lateOrderGmv).toBe(1300);
    expect(states[1].state).toBe('RJ');
    expect(states[1].lateOrders).toBe(10);
    expect(states[1].lateRatePct).toBeCloseTo(20, 4);
  });

  it('enriches worst sellers (>= 20 orders) with dim_sellers origin city/state and filters by state', () => {
    const sellers = [
      { seller_id: 'tiny_worst', total_orders: 19, late_delivery_rate: 0.95, avg_days_to_carrier: 9, avg_review_score: 1.5, cancellation_rate: 0.1 },
      { seller_id: 's_rj', total_orders: 20, late_delivery_rate: 0.35, avg_days_to_carrier: 5, avg_review_score: 3.0, cancellation_rate: 0.02 },
      { seller_id: 's_sp', total_orders: 150, late_delivery_rate: 0.08, avg_days_to_carrier: 2, avg_review_score: 4.3, cancellation_rate: 0.01 },
    ];
    const dimSellers = [
      { seller_id: 's_rj', city: 'rio de janeiro', state: 'RJ' },
      { seller_id: 's_sp', city: 'sao paulo', state: 'SP' },
    ];

    const worst = getWorstSellers(sellers, { minOrders: 20, dimSellers });
    expect(worst.map((s) => s.sellerId)).toEqual(['s_rj', 's_sp']);
    expect(worst[0].originLabel).toBe('Rio De Janeiro, RJ');

    const onlySp = getWorstSellers(sellers, { minOrders: 20, sellerState: 'SP', dimSellers });
    expect(onlySp.map((s) => s.sellerId)).toEqual(['s_sp']);

    const originSummary = computeSellerOriginStates(sellers, dimSellers, { minOrders: 20 });
    expect(originSummary[0].state).toBe('RJ');
    expect(originSummary[0].weightedLateRatePct).toBeCloseTo(35, 4);
  });

  it('enriches category delays with SKU count and bulky/heavy share from dim_products', () => {
    const categories = [
      { category: 'beleza_saude', total_orders: 500, freight_to_price: 0.12, avg_weight_g: 400, avg_volume_cm3: 3000, avg_delay_days: 0.9 },
      { category: 'moveis_escritorio', total_orders: 200, freight_to_price: 0.25, avg_weight_g: 12000, avg_volume_cm3: 65000, avg_delay_days: 3.2 },
    ];
    const dimProducts = [
      { product_id: 'p1', category: 'moveis_escritorio', weight_g: 12000, length_cm: 50, height_cm: 40, width_cm: 30 },
      { product_id: 'p2', category: 'moveis_escritorio', weight_g: 1200, length_cm: 20, height_cm: 10, width_cm: 15 },
      { product_id: 'p3', category: 'beleza_saude', weight_g: 400, length_cm: 15, height_cm: 10, width_cm: 10 },
    ];

    const sorted = getCategoryDelays(categories, { dimProducts });
    expect(sorted[0].category).toBe('moveis_escritorio');
    expect(sorted[0].skuCount).toBe(2);
    expect(sorted[0].bulkySharePct).toBeCloseTo(50, 4);
    expect(sorted[1].skuCount).toBe(1);
    expect(sorted[1].bulkySharePct).toBeCloseTo(0, 4);
  });

  it('normalizes ETL batch pass rate and preserves batch status', () => {
    const runs = [
      { run_id: '2018-02', batch_month: '2018-02', rows_bronze: 1000, rows_quarantined: 40, rows_gold: 250, dq_pass_rate: 0.96, status: 'success', completed_at: '2026-04-02T00:00:00Z' },
      { run_id: '2018-01', batch_month: '2018-01', rows_bronze: 1000, rows_quarantined: 50, rows_gold: 240, dq_pass_rate: 0.95, status: 'success', completed_at: '2026-04-01T00:00:00Z' },
    ];

    const history = getBatchHistory(runs);
    expect(history.map((b) => b.batchMonth)).toEqual(['2018-01', '2018-02']);
    expect(history[0].dqPassRatePct).toBeCloseTo(95, 4);
    expect(history[1].status).toBe('success');
  });
});
