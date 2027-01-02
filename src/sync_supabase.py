"""Copy the Gold tables from the lake into Supabase (Postgres)."""
import os
import tempfile

import psycopg2

from build_warehouse import LAKE, connect, read

# table: (columns, primary key). Names and order match the Gold files.
TABLES = {
    "fact_order_sla": ("""order_id text, customer_unique_id text, customer_state text,
        order_status text, order_purchase_ts timestamp, carrier_ts timestamp,
        estimated_delivery_ts timestamp, actual_delivery_ts timestamp,
        delivery_days bigint, sla_variance_days bigint, is_late_delivery boolean,
        review_score double precision, order_value numeric(14,2)""", "order_id"),
    "fact_order_items": ("""order_id text, order_item_id integer, product_id text,
        seller_id text, price numeric(14,2), freight_value numeric(14,2)""",
        "order_id, order_item_id"),
    "dim_sellers": ("""seller_id text, zip_code_prefix text, city text,
        state text""", "seller_id"),
    "dim_products": ("""product_id text, category text, weight_g double precision,
        length_cm double precision, height_cm double precision,
        width_cm double precision""", "product_id"),
    "dim_customers": ("""customer_unique_id text, zip_code_prefix text, city text,
        state text""", "customer_unique_id"),
    "mart_daily_sla_summary": ("""purchase_date date, customer_state text,
        total_orders bigint, delivered_orders bigint, on_time_pct double precision,
        avg_delivery_days double precision, late_order_gmv numeric(14,2)""",
        "purchase_date, customer_state"),
    "mart_seller_performance": ("""seller_id text, total_orders bigint,
        avg_days_to_carrier double precision, late_delivery_rate double precision,
        avg_review_score double precision, cancellation_rate double precision""",
        "seller_id"),
    "mart_category_delay_drivers": ("""category text, total_orders bigint,
        freight_to_price double precision, avg_weight_g double precision,
        avg_volume_cm3 double precision, avg_delay_days double precision""",
        "category"),
    "etl_run_metadata": ("""run_id text, batch_month text, rows_bronze bigint,
        rows_quarantined bigint, rows_gold bigint, dq_pass_rate double precision,
        status text, completed_at timestamptz""", "run_id"),
}

INDEXES = [
    "CREATE INDEX IF NOT EXISTS ix_fact_purchase ON fact_order_sla (order_purchase_ts)",
    "CREATE INDEX IF NOT EXISTS ix_fact_state ON fact_order_sla (customer_state)",
    "CREATE INDEX IF NOT EXISTS ix_items_seller ON fact_order_items (seller_id)",
    "CREATE INDEX IF NOT EXISTS ix_items_product ON fact_order_items (product_id)",
]


def sync(cur, lake_con, table, columns, key, folder):
    names = [part.split()[0] for part in split_columns(columns)]
    # etl_run_metadata has one file per month; the others have one file.
    pattern = "*/data.parquet" if table == "etl_run_metadata" else "data.parquet"
    path = os.path.join(folder, f"{table}.csv")
    lake_con.execute(
        f"COPY (SELECT {', '.join(names)} FROM {read(f'{LAKE}/gold/{table}/{pattern}')}) "
        f"TO '{path}' (FORMAT csv, HEADER true)")

    cur.execute(f"CREATE TABLE IF NOT EXISTS {table} ({columns}, PRIMARY KEY ({key}))")
    # Blocks Supabase's public API until you add a read policy.
    cur.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")

    # 1. Load into a temporary staging table.
    cur.execute(f"CREATE TEMP TABLE stg_{table} (LIKE {table}) ON COMMIT DROP")
    with open(path, encoding="utf-8") as f:
        cur.copy_expert(f"COPY stg_{table} FROM STDIN WITH (FORMAT csv, HEADER true)", f)

    # 2. Upsert: insert new keys, update existing ones.
    keys = [k.strip() for k in key.split(",")]
    updates = ", ".join(f"{n} = EXCLUDED.{n}" for n in names if n not in keys)
    cur.execute(f"INSERT INTO {table} SELECT * FROM stg_{table} "
                f"ON CONFLICT ({key}) DO UPDATE SET {updates}")

    # 3. Remove rows that are no longer in Gold.
    match = " AND ".join(f"s.{k} = t.{k}" for k in keys)
    cur.execute(f"DELETE FROM {table} t WHERE NOT EXISTS "
                f"(SELECT 1 FROM stg_{table} s WHERE {match})")

    cur.execute(f"SELECT COUNT(*) FROM {table}")
    print(f"{table:<30}{cur.fetchone()[0]:>8} rows")


def split_columns(columns):
    """Split on commas, except the one inside numeric(14,2)."""
    return columns.replace("(14,2)", "").split(",")


def main():
    lake_con = connect()
    db = psycopg2.connect(os.environ["SUPABASE_DB_URL"])
    try:
        # One transaction: readers see the old data or the new, never half.
        with db, db.cursor() as cur, tempfile.TemporaryDirectory() as folder:
            for table, (columns, key) in TABLES.items():
                sync(cur, lake_con, table, columns, key, folder)
            for statement in INDEXES:
                cur.execute(statement)
    finally:
        db.close()


if __name__ == "__main__":
    main()