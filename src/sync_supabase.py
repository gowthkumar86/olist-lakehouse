"""Copy the Gold tables from the lake into Supabase (Postgres)."""
import os
import sys
import tempfile

import psycopg2

SRC_DIR = os.path.dirname(os.path.abspath(__file__))
if SRC_DIR not in sys.path:
    sys.path.insert(0, SRC_DIR)

from build_warehouse import LAKE, connect, read  # noqa: E402

TABLES = {
    "fact_order_sla": ("""order_id text, customer_unique_id text, customer_state text,
        order_status text, order_purchase_ts timestamp, carrier_ts timestamp,
        estimated_delivery_ts timestamp, actual_delivery_ts timestamp,
        delivery_days bigint, sla_variance_days bigint, is_late_delivery boolean,
        review_score double precision, order_value numeric(14,2)""", "order_id"),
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
]


def get_db_url() -> str:
    raw = (
        os.getenv("SUPABASE_DB_URL")
        or os.getenv("DATABASE_URL")
        or ""
    ).strip()
    if raw.startswith(("SUPABASE_DB_URL=", "DATABASE_URL=")):
        raw = raw.split("=", 1)[1].strip()
    if (raw.startswith('"') and raw.endswith('"')) or (raw.startswith("'") and raw.endswith("'")):
        raw = raw[1:-1].strip()
    if not raw:
        raise RuntimeError("Set SUPABASE_DB_URL or DATABASE_URL before running sync_supabase.py")
    return raw


def split_columns(columns: str) -> list[str]:
    parts, buf, depth = [], [], 0
    for ch in columns:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    if buf:
        parts.append("".join(buf).strip())
    return parts


def sync(cur, lake_con, table, columns, key, folder):
    names = [part.split()[0] for part in split_columns(columns)]
    pattern = "*/data.parquet" if table == "etl_run_metadata" else "data.parquet"
    path = os.path.join(folder, f"{table}.csv")

    lake_con.execute(
        f"COPY (SELECT {', '.join(names)} FROM {read(f'{LAKE}/gold/{table}/{pattern}')}) "
        f"TO '{path}' (FORMAT csv, HEADER true, NULL '')"
    )

    cur.execute(f"CREATE TABLE IF NOT EXISTS {table} ({columns}, PRIMARY KEY ({key}))")
    cur.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")

    cur.execute(f"CREATE TEMP TABLE stg_{table} (LIKE {table}) ON COMMIT DROP")
    with open(path, encoding="utf-8") as f:
        cur.copy_expert(
            f"COPY stg_{table} FROM STDIN WITH (FORMAT csv, HEADER true, NULL '')",
            f,
        )

    keys = [k.strip() for k in key.split(",")]
    updates = ", ".join(f"{n} = EXCLUDED.{n}" for n in names if n not in keys)
    cur.execute(
        f"INSERT INTO {table} SELECT * FROM stg_{table} "
        f"ON CONFLICT ({key}) DO UPDATE SET {updates}"
    )

    match = " AND ".join(f"s.{k} = t.{k}" for k in keys)
    cur.execute(
        f"DELETE FROM {table} t WHERE NOT EXISTS "
        f"(SELECT 1 FROM stg_{table} s WHERE {match})"
    )

    cur.execute(f"SELECT COUNT(*) FROM {table}")
    print(f"{table:<30}{cur.fetchone()[0]:>8} rows")


def main():
    lake_con = connect()
    db = psycopg2.connect(get_db_url())
    try:
        with db, db.cursor() as cur, tempfile.TemporaryDirectory() as folder:
            for table, (columns, key) in TABLES.items():
                sync(cur, lake_con, table, columns, key, folder)
            for statement in INDEXES:
                cur.execute(statement)
    finally:
        db.close()


if __name__ == "__main__":
    main()