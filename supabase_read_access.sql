-- Run once in the Supabase SQL Editor. Lets the UI read the summary tables only.
-- fact_order_sla stays private.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mart_daily_sla_summary', 'mart_seller_performance',
                           'mart_category_delay_drivers', 'etl_run_metadata']
  LOOP
    EXECUTE format('GRANT SELECT ON %I TO anon', t);
    EXECUTE format('DROP POLICY IF EXISTS ui_read ON %I', t);
    EXECUTE format('CREATE POLICY ui_read ON %I FOR SELECT TO anon USING (true)', t);
  END LOOP;
END $$;
