import { describe, expect, it } from 'vitest';
import {
  assertPublishableKey,
  fetchAllRows,
  loadDashboardData,
} from '../src/supabaseClient.js';
import {
  computeLateOrdersByState,
  computeOverallKpis,
  getBatchHistory,
  getCategoryDelays,
  getWorstSellers,
} from '../src/metrics.js';

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

function createMockSupabaseClient(tables) {
  const calls = [];
  return {
    calls,
    from(table) {
      let orderSpecs = [];
      const builder = {
        select() {
          return builder;
        },
        order(column, { ascending = true } = {}) {
          orderSpecs.push({ column, ascending });
          return builder;
        },
        async range(from, to) {
          calls.push({ table, from, to, orderSpecs: [...orderSpecs] });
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

describe('Supabase read-only security guardrails', () => {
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

  it('blocks reading private fact_order_sla table', async () => {
    const mockClient = createMockSupabaseClient({ fact_order_sla: [] });
    await expect(fetchAllRows(mockClient, 'fact_order_sla')).rejects.toThrow(
      /not in the read-only allowlist/i
    );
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
      seller_id: `seller_${String(i).padStart(4, '0')}`,
      total_orders: 25,
      avg_days_to_carrier: 2,
      late_delivery_rate: 0.1,
      avg_review_score: 4.1,
      cancellation_rate: 0.01,
    }));
    const client = createMockSupabaseClient({ mart_seller_performance: rows });

    const result = await fetchAllRows(client, 'mart_seller_performance', { pageSize: 1000 });
    expect(result.rows).toHaveLength(2000);
    expect(result.pagesFetched).toBe(3);
  });

  it('loads all four Gold/audit tables in parallel', async () => {
    const client = createMockSupabaseClient({
      mart_daily_sla_summary: [{ purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 10, delivered_orders: 10, on_time_pct: 90, avg_delivery_days: 8, late_order_gmv: 100 }],
      mart_seller_performance: [{ seller_id: 's1', total_orders: 25, avg_days_to_carrier: 2, late_delivery_rate: 0.2, avg_review_score: 4, cancellation_rate: 0 }],
      mart_category_delay_drivers: [{ category: 'audio', total_orders: 50, freight_to_price: 0.15, avg_weight_g: 500, avg_volume_cm3: 2000, avg_delay_days: 1.5 }],
      etl_run_metadata: [{ run_id: '2018-01', batch_month: '2018-01', rows_bronze: 1000, rows_quarantined: 50, rows_gold: 200, dq_pass_rate: 0.95, status: 'success', completed_at: '2026-01-01T00:00:00Z' }],
    });

    const loaded = await loadDashboardData(client, { pageSize: 1000 });
    expect(loaded.meta.totalRows).toBe(4);
    expect(loaded.meta.totalPages).toBe(4);
  });
});

describe('Dashboard metric calculations', () => {
  it('computes on-time % weighted by delivered_orders (not unweighted mean)', () => {
    const daily = [
      // 100 delivered @ 90% on-time
      { purchase_date: '2018-01-01', customer_state: 'SP', total_orders: 105, delivered_orders: 100, on_time_pct: 90, avg_delivery_days: 8, late_order_gmv: 1500 },
      // 10 delivered @ 50% on-time
      { purchase_date: '2018-01-01', customer_state: 'RJ', total_orders: 12, delivered_orders: 10, on_time_pct: 50, avg_delivery_days: 19, late_order_gmv: 900 },
      // 0 delivered (null on_time_pct) should not affect weighted average
      { purchase_date: '2018-01-02', customer_state: 'AC', total_orders: 3, delivered_orders: 0, on_time_pct: null, avg_delivery_days: null, late_order_gmv: 0 },
    ];

    const kpis = computeOverallKpis(daily);
    expect(kpis.totalOrders).toBe(120);
    expect(kpis.deliveredOrders).toBe(110);
    // Weighted: (100*90 + 10*50) / 110 = 9500 / 110 = 86.3636...
    expect(kpis.onTimePct).toBeCloseTo(9500 / 110, 4);
    expect(kpis.lateOrderGmv).toBe(2400);
    // Late orders: 10 + 5 = 15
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
    expect(states[0].lateOrders).toBe(13); // 5 + 8
    expect(states[0].lateOrderGmv).toBe(1300);
    expect(states[1].state).toBe('RJ');
    expect(states[1].lateOrders).toBe(10);
    expect(states[1].lateRatePct).toBeCloseTo(20, 4);
  });

  it('filters worst sellers to at least 20 orders and sorts by late_delivery_rate desc', () => {
    const sellers = [
      { seller_id: 'tiny_worst', total_orders: 19, late_delivery_rate: 0.95, avg_days_to_carrier: 9, avg_review_score: 1.5, cancellation_rate: 0.1 },
      { seller_id: 'qualifying_bad', total_orders: 20, late_delivery_rate: 0.35, avg_days_to_carrier: 5, avg_review_score: 3.0, cancellation_rate: 0.02 },
      { seller_id: 'qualifying_ok', total_orders: 150, late_delivery_rate: 0.08, avg_days_to_carrier: 2, avg_review_score: 4.3, cancellation_rate: 0.01 },
    ];

    const worst = getWorstSellers(sellers, { minOrders: 20 });
    expect(worst.map((s) => s.sellerId)).toEqual(['qualifying_bad', 'qualifying_ok']);
    expect(worst[0].lateDeliveryRatePct).toBeCloseTo(35, 4);
  });

  it('sorts categories by avg_delay_days descending', () => {
    const categories = [
      { category: 'beleza_saude', total_orders: 500, freight_to_price: 0.12, avg_weight_g: 400, avg_volume_cm3: 3000, avg_delay_days: 0.9 },
      { category: 'moveis_escritorio', total_orders: 200, freight_to_price: 0.25, avg_weight_g: 12000, avg_volume_cm3: 65000, avg_delay_days: 3.2 },
    ];

    const sorted = getCategoryDelays(categories);
    expect(sorted[0].category).toBe('moveis_escritorio');
    expect(sorted[0].avgDelayDays).toBe(3.2);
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
