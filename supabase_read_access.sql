-- Run once in the Supabase SQL Editor. Lets the UI read the summary marts
-- and non-PII dimensions only.
-- fact_order_sla, fact_order_items, and dim_customers (PII) stay private.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mart_daily_sla_summary', 'mart_seller_performance',
                           'mart_category_delay_drivers', 'etl_run_metadata',
                           'dim_products']
  LOOP
    EXECUTE format('GRANT SELECT ON %I TO anon', t);
    EXECUTE format('DROP POLICY IF EXISTS ui_read ON %I', t);
    EXECUTE format('CREATE POLICY ui_read ON %I FOR SELECT TO anon USING (true)', t);
  END LOOP;
END $$;

-- Expose only seller origin city/state from dim_sellers (omit zip_code_prefix).
REVOKE SELECT ON dim_sellers FROM anon;
GRANT SELECT (seller_id, city, state) ON dim_sellers TO anon;
DROP POLICY IF EXISTS ui_read ON dim_sellers;
CREATE POLICY ui_read ON dim_sellers FOR SELECT TO anon USING (true);
