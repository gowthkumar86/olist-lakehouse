import { createClient } from '@supabase/supabase-js';

/**
 * Only the 4 Gold/audit marts plus 2 non-PII dimensions granted to the `anon`
 * role in `supabase_read_access.sql`.
 * `fact_order_sla`, `fact_order_items`, and `dim_customers` (PII) stay private.
 */
export const ALLOWED_TABLES = Object.freeze([
  'mart_daily_sla_summary',
  'mart_seller_performance',
  'mart_category_delay_drivers',
  'etl_run_metadata',
  'dim_sellers',
  'dim_products',
]);

export const DEFAULT_PAGE_SIZE = 1000;

/**
 * Deterministic primary-key ordering per table so `.range(from, to)` pagination
 * never skips or duplicates rows across page boundaries.
 * Note: `dim_sellers` intentionally omits `zip_code_prefix`.
 */
const TABLE_SPECS = {
  mart_daily_sla_summary: {
    select:
      'purchase_date,customer_state,total_orders,delivered_orders,on_time_pct,avg_delivery_days,late_order_gmv',
    orderBy: [
      { column: 'purchase_date', ascending: true },
      { column: 'customer_state', ascending: true },
    ],
  },
  mart_seller_performance: {
    select:
      'seller_id,total_orders,avg_days_to_carrier,late_delivery_rate,avg_review_score,cancellation_rate',
    orderBy: [{ column: 'seller_id', ascending: true }],
  },
  mart_category_delay_drivers: {
    select:
      'category,total_orders,freight_to_price,avg_weight_g,avg_volume_cm3,avg_delay_days',
    orderBy: [{ column: 'category', ascending: true }],
  },
  etl_run_metadata: {
    select:
      'run_id,batch_month,rows_bronze,rows_quarantined,rows_gold,dq_pass_rate,status,completed_at',
    orderBy: [
      { column: 'batch_month', ascending: true },
      { column: 'run_id', ascending: true },
    ],
  },
  dim_sellers: {
    select: 'seller_id,city,state',
    orderBy: [{ column: 'seller_id', ascending: true }],
  },
  dim_products: {
    select: 'product_id,category,weight_g,length_cm,height_cm,width_cm',
    orderBy: [{ column: 'product_id', ascending: true }],
  },
};

function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Guardrail: refuse any secret / service_role key at runtime so privileged
 * credentials can never be used by this read-only browser client.
 */
export function assertPublishableKey(key) {
  if (!key || typeof key !== 'string') {
    throw new Error('Missing Supabase anon (publishable) key.');
  }
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) {
    throw new Error(
      'Refusing to initialize: a Supabase secret key was provided. Use only the anon (publishable) key.'
    );
  }
  const payload = decodeJwtPayload(trimmed);
  if (payload && payload.role && payload.role !== 'anon') {
    throw new Error(
      `Refusing to initialize: key role is "${payload.role}". Only the "anon" (publishable) key is permitted.`
    );
  }
}

export function getSupabaseConfig() {
  const url =
    (typeof __SUPABASE_URL__ !== 'undefined' ? __SUPABASE_URL__ : '') ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
    '';
  const anonKey =
    (typeof __SUPABASE_ANON_KEY__ !== 'undefined' ? __SUPABASE_ANON_KEY__ : '') ||
    (typeof import.meta !== 'undefined' &&
      (import.meta.env?.VITE_SUPABASE_ANON_KEY ||
        import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY)) ||
    '';

  return {
    url: url.trim(),
    anonKey: anonKey.trim(),
    configured: Boolean(url.trim() && anonKey.trim()),
  };
}

export function createReadOnlySupabaseClient({ url, anonKey } = getSupabaseConfig()) {
  if (!url) {
    throw new Error('Missing VITE_SUPABASE_URL environment variable.');
  }
  assertPublishableKey(anonKey);

  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Page through all rows of an allowlisted table beyond Supabase/PostgREST's
 * default 1,000-row response cap using `.range(from, to)`.
 */
export async function fetchAllRows(
  client,
  table,
  { select, orderBy = [], pageSize = DEFAULT_PAGE_SIZE, onPage } = {}
) {
  if (!ALLOWED_TABLES.includes(table)) {
    throw new Error(`Table "${table}" is not in the read-only allowlist.`);
  }
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error(`pageSize must be a positive integer (received ${pageSize}).`);
  }

  const spec = TABLE_SPECS[table];
  const columns = select || spec.select;
  const ordering = orderBy.length > 0 ? orderBy : spec.orderBy;

  const rows = [];
  let from = 0;
  let pagesFetched = 0;

  while (true) {
    let query = client.from(table).select(columns);
    for (const { column, ascending = true } of ordering) {
      query = query.order(column, { ascending });
    }
    const to = from + pageSize - 1;
    const { data, error } = await query.range(from, to);

    if (error) {
      throw new Error(`Failed reading ${table} (rows ${from}-${to}): ${error.message}`);
    }

    const batch = Array.isArray(data) ? data : [];
    pagesFetched += 1;
    rows.push(...batch);

    if (typeof onPage === 'function') {
      onPage({ table, pagesFetched, rowsLoaded: rows.length, batchSize: batch.length });
    }

    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return { rows, pagesFetched };
}

async function fetchOptionalDimension(client, table, options) {
  try {
    const res = await fetchAllRows(client, table, options);
    return { ...res, warning: null };
  } catch (err) {
    return {
      rows: [],
      pagesFetched: 0,
      warning: `${table} unavailable (${err instanceof Error ? err.message : String(err)}). Re-run supabase_read_access.sql to enable dimension enrichment.`,
    };
  }
}

/**
 * Fetch the four core Gold/audit tables plus the two non-PII dimension tables
 * (`dim_sellers` and `dim_products`) in parallel, paging through every table
 * until exhausted.
 */
export async function loadDashboardData(
  client,
  { pageSize = DEFAULT_PAGE_SIZE, onProgress } = {}
) {
  const startedAt = Date.now();
  const [dailySla, sellers, categories, etlRuns, dimSellers, dimProducts] =
    await Promise.all([
      fetchAllRows(client, 'mart_daily_sla_summary', { pageSize, onPage: onProgress }),
      fetchAllRows(client, 'mart_seller_performance', { pageSize, onPage: onProgress }),
      fetchAllRows(client, 'mart_category_delay_drivers', { pageSize, onPage: onProgress }),
      fetchAllRows(client, 'etl_run_metadata', { pageSize, onPage: onProgress }),
      fetchOptionalDimension(client, 'dim_sellers', { pageSize, onPage: onProgress }),
      fetchOptionalDimension(client, 'dim_products', { pageSize, onPage: onProgress }),
    ]);

  const warnings = [dimSellers.warning, dimProducts.warning].filter(Boolean);

  const totalRows =
    dailySla.rows.length +
    sellers.rows.length +
    categories.rows.length +
    etlRuns.rows.length +
    dimSellers.rows.length +
    dimProducts.rows.length;
  const totalPages =
    dailySla.pagesFetched +
    sellers.pagesFetched +
    categories.pagesFetched +
    etlRuns.pagesFetched +
    dimSellers.pagesFetched +
    dimProducts.pagesFetched;

  return {
    dailySla: dailySla.rows,
    sellers: sellers.rows,
    categories: categories.rows,
    etlRuns: etlRuns.rows,
    dimSellers: dimSellers.rows,
    dimProducts: dimProducts.rows,
    meta: {
      source: 'supabase',
      fetchedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
      totalRows,
      totalPages,
      pageSize,
      warnings,
      tableCounts: {
        mart_daily_sla_summary: dailySla.rows.length,
        mart_seller_performance: sellers.rows.length,
        mart_category_delay_drivers: categories.rows.length,
        etl_run_metadata: etlRuns.rows.length,
        dim_sellers: dimSellers.rows.length,
        dim_products: dimProducts.rows.length,
      },
      tablePages: {
        mart_daily_sla_summary: dailySla.pagesFetched,
        mart_seller_performance: sellers.pagesFetched,
        mart_category_delay_drivers: categories.pagesFetched,
        etl_run_metadata: etlRuns.pagesFetched,
        dim_sellers: dimSellers.pagesFetched,
        dim_products: dimProducts.pagesFetched,
      },
    },
  };
}
