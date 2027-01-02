/**
 * Local sample dataset matching the exact schema of the 4 Gold/audit tables
 * plus the 2 non-PII dimensions (`dim_sellers` city/state and `dim_products`).
 * Used ONLY when the user explicitly clicks "Preview with sample data" while
 * Supabase environment variables are not configured.
 */
export function buildSampleDashboardData() {
  const states = [
    { state: 'SP', baseOrders: 68, onTime: 94.6, avgDays: 8.6, lateGmvPerLate: 158 },
    { state: 'RJ', baseOrders: 24, onTime: 86.2, avgDays: 14.8, lateGmvPerLate: 184 },
    { state: 'MG', baseOrders: 20, onTime: 93.8, avgDays: 11.4, lateGmvPerLate: 162 },
    { state: 'RS', baseOrders: 11, onTime: 92.5, avgDays: 14.2, lateGmvPerLate: 169 },
    { state: 'PR', baseOrders: 10, onTime: 94.1, avgDays: 11.3, lateGmvPerLate: 152 },
    { state: 'BA', baseOrders: 8, onTime: 85.4, avgDays: 18.6, lateGmvPerLate: 196 },
    { state: 'SC', baseOrders: 7, onTime: 91.2, avgDays: 14.1, lateGmvPerLate: 164 },
    { state: 'CE', baseOrders: 5, onTime: 83.9, avgDays: 20.4, lateGmvPerLate: 212 },
    { state: 'PE', baseOrders: 5, onTime: 87.3, avgDays: 17.8, lateGmvPerLate: 194 },
    { state: 'DF', baseOrders: 5, onTime: 92.1, avgDays: 12.6, lateGmvPerLate: 172 },
    { state: 'ES', baseOrders: 4, onTime: 86.8, avgDays: 15.4, lateGmvPerLate: 178 },
    { state: 'GO', baseOrders: 4, onTime: 91.7, avgDays: 14.9, lateGmvPerLate: 166 },
    { state: 'MA', baseOrders: 3, onTime: 79.4, avgDays: 21.8, lateGmvPerLate: 218 },
    { state: 'AL', baseOrders: 2, onTime: 76.2, avgDays: 23.4, lateGmvPerLate: 224 },
    { state: 'PA', baseOrders: 3, onTime: 85.9, avgDays: 22.9, lateGmvPerLate: 208 },
  ];

  const months = [
    '2017-09',
    '2017-10',
    '2017-11',
    '2017-12',
    '2018-01',
    '2018-02',
    '2018-03',
    '2018-04',
    '2018-05',
    '2018-06',
    '2018-07',
    '2018-08',
  ];

  const dailySla = [];
  months.forEach((month, mIdx) => {
    const seasonalDip = month === '2017-11' || month === '2018-03' ? -4.8 : month === '2018-02' ? -3.2 : 0.4;
    const volumeBoost = month === '2017-11' ? 1.42 : 0.92 + mIdx * 0.035;
    for (let day = 1; day <= 14; day += 1) {
      const dd = String(day * 2).padStart(2, '0');
      const purchase_date = `${month}-${dd}`;
      states.forEach((s, sIdx) => {
        const wave = ((mIdx * 7 + day * 3 + sIdx) % 5) - 2;
        const total_orders = Math.max(1, Math.round(s.baseOrders * volumeBoost + wave));
        const delivered_orders = Math.max(1, Math.round(total_orders * 0.97));
        const on_time_pct = Number(
          Math.min(99.5, Math.max(62, s.onTime + seasonalDip + wave * 0.65)).toFixed(2)
        );
        const lateCount = delivered_orders * (1 - on_time_pct / 100);
        dailySla.push({
          purchase_date,
          customer_state: s.state,
          total_orders,
          delivered_orders,
          on_time_pct,
          avg_delivery_days: Number((s.avgDays - seasonalDip * 0.28 + wave * 0.2).toFixed(2)),
          late_order_gmv: Number((lateCount * s.lateGmvPerLate).toFixed(2)),
        });
      });
    }
  });

  const sellers = [
    { seller_id: '54965bbe3e4f07ae045b90b0b8541f52', total_orders: 74, avg_days_to_carrier: 6.8, late_delivery_rate: 0.3649, avg_review_score: 2.91, cancellation_rate: 0.027 },
    { seller_id: '2a1348e9addc1af5aaa619b1a3679d6b', total_orders: 51, avg_days_to_carrier: 5.4, late_delivery_rate: 0.3137, avg_review_score: 3.18, cancellation_rate: 0.0196 },
    { seller_id: '8e6d7754bc7e0f22c96d255ebda59eba', total_orders: 98, avg_days_to_carrier: 4.9, late_delivery_rate: 0.2755, avg_review_score: 3.34, cancellation_rate: 0.0102 },
    { seller_id: '1ca7077d890b907f89be8c954a02686a', total_orders: 112, avg_days_to_carrier: 5.2, late_delivery_rate: 0.2589, avg_review_score: 3.22, cancellation_rate: 0.0268 },
    { seller_id: 'a49928bcdf77c55c6d6e05e09a9b4ca5', total_orders: 86, avg_days_to_carrier: 4.3, late_delivery_rate: 0.2326, avg_review_score: 3.45, cancellation_rate: 0.0116 },
    { seller_id: '7c67e1448b00f6e969d365cea6b010ab', total_orders: 342, avg_days_to_carrier: 4.1, late_delivery_rate: 0.2105, avg_review_score: 3.52, cancellation_rate: 0.0088 },
    { seller_id: '6560211a19b47992c3666cc44a7e94c0', total_orders: 215, avg_days_to_carrier: 3.8, late_delivery_rate: 0.186, avg_review_score: 3.74, cancellation_rate: 0.0093 },
    { seller_id: '4a3ca9315b744ce9f8e9374361493884', total_orders: 418, avg_days_to_carrier: 3.4, late_delivery_rate: 0.1627, avg_review_score: 3.89, cancellation_rate: 0.0072 },
    { seller_id: 'cc419e0650a3c5ba77189a1882b7556a', total_orders: 290, avg_days_to_carrier: 2.9, late_delivery_rate: 0.1379, avg_review_score: 4.02, cancellation_rate: 0.0069 },
    { seller_id: 'ea8482cd71df3c1969d7b9473ff13abc', total_orders: 164, avg_days_to_carrier: 2.6, late_delivery_rate: 0.1159, avg_review_score: 4.11, cancellation_rate: 0.0061 },
    { seller_id: '1f50f920176fa81dab994f9023523100', total_orders: 245, avg_days_to_carrier: 2.2, late_delivery_rate: 0.0939, avg_review_score: 4.24, cancellation_rate: 0.0041 },
    { seller_id: '9f505651f3eda6aab9c2974347a8e0e2', total_orders: 14, avg_days_to_carrier: 7.9, late_delivery_rate: 0.5, avg_review_score: 2.4, cancellation_rate: 0.0714 },
  ];

  // Non-PII seller origin dimension (city & state only; zip_code_prefix omitted)
  const dimSellers = [
    { seller_id: '54965bbe3e4f07ae045b90b0b8541f52', city: 'rio de janeiro', state: 'RJ' },
    { seller_id: '2a1348e9addc1af5aaa619b1a3679d6b', city: 'belo horizonte', state: 'MG' },
    { seller_id: '8e6d7754bc7e0f22c96d255ebda59eba', city: 'sao jose dos campos', state: 'SP' },
    { seller_id: '1ca7077d890b907f89be8c954a02686a', city: 'curitiba', state: 'PR' },
    { seller_id: 'a49928bcdf77c55c6d6e05e09a9b4ca5', city: 'sao paulo', state: 'SP' },
    { seller_id: '7c67e1448b00f6e969d365cea6b010ab', city: 'itaquaquecetuba', state: 'SP' },
    { seller_id: '6560211a19b47992c3666cc44a7e94c0', city: 'sao paulo', state: 'SP' },
    { seller_id: '4a3ca9315b744ce9f8e9374361493884', city: 'ibitinga', state: 'SP' },
    { seller_id: 'cc419e0650a3c5ba77189a1882b7556a', city: 'santo andre', state: 'SP' },
    { seller_id: 'ea8482cd71df3c1969d7b9473ff13abc', city: 'maringa', state: 'PR' },
    { seller_id: '1f50f920176fa81dab994f9023523100', city: 'sao jose do rio preto', state: 'SP' },
    { seller_id: '9f505651f3eda6aab9c2974347a8e0e2', city: 'salvador', state: 'BA' },
  ];

  const categories = [
    { category: 'moveis_escritorio', total_orders: 1273, freight_to_price: 0.2412, avg_weight_g: 12480.5, avg_volume_cm3: 68420.0, avg_delay_days: 3.18 },
    { category: 'moveis_colchao_e_estofado', total_orders: 38, freight_to_price: 0.2984, avg_weight_g: 14120.0, avg_volume_cm3: 94210.0, avg_delay_days: 2.86 },
    { category: 'audio', total_orders: 350, freight_to_price: 0.1685, avg_weight_g: 1280.4, avg_volume_cm3: 8940.2, avg_delay_days: 2.14 },
    { category: 'casa_conforto', total_orders: 397, freight_to_price: 0.1924, avg_weight_g: 3120.0, avg_volume_cm3: 28100.5, avg_delay_days: 1.92 },
    { category: 'fashion_roupa_masculina', total_orders: 112, freight_to_price: 0.2241, avg_weight_g: 490.2, avg_volume_cm3: 4120.0, avg_delay_days: 1.78 },
    { category: 'eletronicos', total_orders: 2550, freight_to_price: 0.1842, avg_weight_g: 980.6, avg_volume_cm3: 6420.8, avg_delay_days: 1.64 },
    { category: 'cama_mesa_banho', total_orders: 9417, freight_to_price: 0.2148, avg_weight_g: 2450.3, avg_volume_cm3: 21450.0, avg_delay_days: 1.47 },
    { category: 'moveis_decoracao', total_orders: 6449, freight_to_price: 0.2365, avg_weight_g: 3820.1, avg_volume_cm3: 32900.4, avg_delay_days: 1.41 },
    { category: 'informatica_acessorios', total_orders: 6689, freight_to_price: 0.1592, avg_weight_g: 1120.8, avg_volume_cm3: 9820.6, avg_delay_days: 1.29 },
    { category: 'esporte_lazer', total_orders: 7720, freight_to_price: 0.1724, avg_weight_g: 2040.0, avg_volume_cm3: 17420.3, avg_delay_days: 1.08 },
    { category: 'beleza_saude', total_orders: 8836, freight_to_price: 0.1486, avg_weight_g: 890.5, avg_volume_cm3: 7180.0, avg_delay_days: 0.96 },
    { category: 'relogios_presentes', total_orders: 5624, freight_to_price: 0.0894, avg_weight_g: 420.0, avg_volume_cm3: 3180.0, avg_delay_days: 0.89 },
  ];

  // Non-PII product dimension sample rows matching each category's physical profile
  const dimProducts = [];
  const productProfiles = {
    moveis_escritorio: { skus: 24, bulkyRatio: 0.88, weight: 12400, dims: [55, 42, 30] },
    moveis_colchao_e_estofado: { skus: 8, bulkyRatio: 1.0, weight: 14100, dims: [70, 45, 30] },
    audio: { skus: 14, bulkyRatio: 0.14, weight: 1250, dims: [24, 18, 20] },
    casa_conforto: { skus: 16, bulkyRatio: 0.5, weight: 3100, dims: [42, 26, 26] },
    fashion_roupa_masculina: { skus: 12, bulkyRatio: 0.0, weight: 480, dims: [22, 10, 18] },
    eletronicos: { skus: 32, bulkyRatio: 0.09, weight: 980, dims: [22, 15, 19] },
    cama_mesa_banho: { skus: 56, bulkyRatio: 0.36, weight: 2450, dims: [38, 22, 26] },
    moveis_decoracao: { skus: 48, bulkyRatio: 0.58, weight: 3820, dims: [44, 28, 27] },
    informatica_acessorios: { skus: 42, bulkyRatio: 0.12, weight: 1120, dims: [25, 16, 24] },
    esporte_lazer: { skus: 44, bulkyRatio: 0.25, weight: 2040, dims: [34, 22, 23] },
    beleza_saude: { skus: 50, bulkyRatio: 0.06, weight: 890, dims: [22, 15, 22] },
    relogios_presentes: { skus: 36, bulkyRatio: 0.0, weight: 420, dims: [18, 11, 16] },
  };
  let pid = 1;
  for (const [category, profile] of Object.entries(productProfiles)) {
    const bulkyTarget = Math.round(profile.skus * profile.bulkyRatio);
    for (let i = 0; i < profile.skus; i += 1) {
      const isBulky = i < bulkyTarget;
      dimProducts.push({
        product_id: `prod_${String(pid++).padStart(4, '0')}`,
        category,
        weight_g: isBulky ? Math.max(5400, profile.weight) : Math.min(1800, profile.weight),
        length_cm: isBulky ? Math.max(40, profile.dims[0]) : Math.min(24, profile.dims[0]),
        height_cm: isBulky ? Math.max(28, profile.dims[1]) : Math.min(16, profile.dims[1]),
        width_cm: isBulky ? Math.max(25, profile.dims[2]) : Math.min(18, profile.dims[2]),
      });
    }
  }

  const etlRuns = months.map((batch_month, idx) => {
    const rows_bronze = 18200 + idx * 1450 + (batch_month === '2017-11' ? 6800 : 0);
    const dq_pass_rate = Number((0.946 + ((idx * 3) % 7) * 0.0021).toFixed(4));
    const rows_quarantined = Math.round(rows_bronze * (1 - dq_pass_rate));
    const rows_gold = Math.round((rows_bronze - rows_quarantined) * 0.24);
    return {
      run_id: batch_month,
      batch_month,
      rows_bronze,
      rows_quarantined,
      rows_gold,
      dq_pass_rate,
      status: 'success',
      completed_at: `2026-04-${String(10 + idx).padStart(2, '0')}T08:${String(12 + idx * 3).padStart(2, '0')}:00Z`,
    };
  });

  return {
    dailySla,
    sellers,
    categories,
    etlRuns,
    dimSellers,
    dimProducts,
    meta: {
      source: 'sample',
      fetchedAt: new Date().toISOString(),
      elapsedMs: 14,
      warnings: [],
      totalRows:
        dailySla.length +
        sellers.length +
        categories.length +
        etlRuns.length +
        dimSellers.length +
        dimProducts.length,
      totalPages: 6,
      pageSize: 1000,
      tableCounts: {
        mart_daily_sla_summary: dailySla.length,
        mart_seller_performance: sellers.length,
        mart_category_delay_drivers: categories.length,
        etl_run_metadata: etlRuns.length,
        dim_sellers: dimSellers.length,
        dim_products: dimProducts.length,
      },
      tablePages: {
        mart_daily_sla_summary: 3,
        mart_seller_performance: 1,
        mart_category_delay_drivers: 1,
        etl_run_metadata: 1,
        dim_sellers: 1,
        dim_products: 1,
      },
    },
  };
}
