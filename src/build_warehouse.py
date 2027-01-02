"""Build Silver (typed) and Gold (answers) tables with DuckDB."""
import argparse
import os

import duckdb

LAKE = os.getenv("LAKE_ROOT", "s3://olist-lake")

# Silver: same rows as staged, with real data types.
SILVER = {
    "orders": """order_id, customer_id, order_status,
        CAST(order_purchase_timestamp AS TIMESTAMP) AS purchase_ts,
        CAST(order_delivered_carrier_date AS TIMESTAMP) AS carrier_ts,
        CAST(order_delivered_customer_date AS TIMESTAMP) AS delivered_ts,
        CAST(order_estimated_delivery_date AS TIMESTAMP) AS estimated_ts""",
    "order_items": """order_id, CAST(order_item_id AS INTEGER) AS order_item_id,
        product_id, seller_id,
        CAST(price AS DECIMAL(12,2)) AS price,
        CAST(freight_value AS DECIMAL(12,2)) AS freight_value""",
    "order_payments": """order_id, payment_type,
        CAST(payment_value AS DECIMAL(12,2)) AS payment_value""",
    "order_reviews": """review_id, order_id,
        CAST(review_score AS INTEGER) AS review_score""",
}

# Gold: built in this order, because later marts read fact_order_sla.
GOLD = {
    # One row per order.
    "fact_order_sla": """
        WITH reviews AS (
            SELECT order_id, AVG(review_score) AS review_score
            FROM order_reviews GROUP BY order_id),
        totals AS (
            SELECT order_id, SUM(price + freight_value) AS order_value
            FROM order_items GROUP BY order_id)
        SELECT o.order_id, c.customer_unique_id, c.customer_state, o.order_status,
            o.purchase_ts AS order_purchase_ts,
            o.carrier_ts,
            o.estimated_ts AS estimated_delivery_ts,
            o.delivered_ts AS actual_delivery_ts,
            date_diff('day', o.purchase_ts, o.delivered_ts) AS delivery_days,
            date_diff('day', o.estimated_ts, o.delivered_ts) AS sla_variance_days,
            -- Empty (not false) when the order was never delivered.
            CAST(o.delivered_ts AS DATE) > CAST(o.estimated_ts AS DATE) AS is_late_delivery,
            r.review_score, t.order_value
        FROM orders o
        LEFT JOIN customers c USING (customer_id)
        LEFT JOIN reviews r USING (order_id)
        LEFT JOIN totals t USING (order_id)""",
    # One row per item in an order: links orders to sellers and products.
    "fact_order_items": """
        SELECT order_id, order_item_id, product_id, seller_id, price, freight_value
        FROM order_items""",
    # One row per seller.
    "dim_sellers": """
        SELECT seller_id, seller_zip_code_prefix AS zip_code_prefix,
            seller_city AS city, seller_state AS state
        FROM sellers""",
    # One row per product.
    "dim_products": """
        SELECT product_id, product_category_name AS category,
            CAST(product_weight_g AS DOUBLE) AS weight_g,
            CAST(product_length_cm AS DOUBLE) AS length_cm,
            CAST(product_height_cm AS DOUBLE) AS height_cm,
            CAST(product_width_cm AS DOUBLE) AS width_cm
        FROM products""",
    # One row per person. Olist gives a new customer_id for every order.
    "dim_customers": """
        SELECT customer_unique_id, customer_zip_code_prefix AS zip_code_prefix,
            customer_city AS city, customer_state AS state
        FROM customers
        QUALIFY ROW_NUMBER() OVER (
            PARTITION BY customer_unique_id ORDER BY customer_id) = 1""",
    # One row per day and customer state.
    "mart_daily_sla_summary": """
        SELECT CAST(order_purchase_ts AS DATE) AS purchase_date, customer_state,
            COUNT(*) AS total_orders,
            COUNT(is_late_delivery) AS delivered_orders,
            ROUND(100 * AVG(CASE WHEN NOT is_late_delivery THEN 1
                                 WHEN is_late_delivery THEN 0 END), 2) AS on_time_pct,
            ROUND(AVG(delivery_days), 2) AS avg_delivery_days,
            COALESCE(SUM(order_value) FILTER (WHERE is_late_delivery), 0) AS late_order_gmv
        FROM fact_order_sla GROUP BY ALL""",
    # One row per seller.
    "mart_seller_performance": """
        WITH seller_orders AS (
            SELECT DISTINCT seller_id, order_id FROM order_items)
        SELECT s.seller_id,
            COUNT(*) AS total_orders,
            ROUND(AVG(date_diff('day', f.order_purchase_ts, f.carrier_ts)), 2) AS avg_days_to_carrier,
            ROUND(AVG(CAST(f.is_late_delivery AS INTEGER)), 4) AS late_delivery_rate,
            ROUND(AVG(f.review_score), 2) AS avg_review_score,
            ROUND(AVG(CAST(f.order_status = 'canceled' AS INTEGER)), 4) AS cancellation_rate
        FROM seller_orders s JOIN fact_order_sla f USING (order_id)
        GROUP BY s.seller_id""",
    # One row per product category.
    "mart_category_delay_drivers": """
        SELECT COALESCE(p.product_category_name, 'unknown') AS category,
            COUNT(DISTINCT i.order_id) AS total_orders,
            ROUND(SUM(i.freight_value) / NULLIF(SUM(i.price), 0), 4) AS freight_to_price,
            ROUND(AVG(CAST(p.product_weight_g AS DOUBLE)), 1) AS avg_weight_g,
            ROUND(AVG(CAST(p.product_length_cm AS DOUBLE)
                * CAST(p.product_height_cm AS DOUBLE)
                * CAST(p.product_width_cm AS DOUBLE)), 1) AS avg_volume_cm3,
            ROUND(AVG(GREATEST(f.sla_variance_days, 0))
                FILTER (WHERE f.sla_variance_days IS NOT NULL), 2) AS avg_delay_days
        FROM order_items i
        JOIN fact_order_sla f USING (order_id)
        LEFT JOIN products p USING (product_id)
        GROUP BY ALL""",
}


def connect():
    con = duckdb.connect()
    if LAKE.startswith("s3://"):
        con.execute("INSTALL httpfs; LOAD httpfs;")
        con.execute("""CREATE SECRET (TYPE s3, KEY_ID 'test', SECRET 'test',
            REGION 'us-east-1', ENDPOINT 'floci:4566',
            URL_STYLE 'path', USE_SSL false)""")
    return con


def write(con, query, path):
    if not LAKE.startswith("s3://"):
        os.makedirs(os.path.dirname(path), exist_ok=True)
    # Same path every run, so a rerun overwrites.
    con.execute(f"COPY ({query}) TO '{path}' (FORMAT parquet)")


def read(path):
    return f"read_parquet('{path}', hive_partitioning=false)"


def count(con, path):
    return con.execute(f"SELECT COUNT(*) FROM {read(path)}").fetchone()[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--month", required=True, help="YYYY-MM")
    month = parser.parse_args().month
    part = f"year_month={month}/data.parquet"
    con = connect()

    for name, columns in SILVER.items():
        source = read(f"{LAKE}/staged/{name}/{part}")
        write(con, f"SELECT {columns} FROM {source}", f"{LAKE}/silver/{name}/{part}")

    # Gold is rebuilt from every Silver month.
    for name in SILVER:
        con.execute(f"CREATE VIEW {name} AS SELECT * FROM "
                    + read(f"{LAKE}/silver/{name}/*/data.parquet"))
    for name in ["customers", "sellers", "products"]:
        con.execute(f"CREATE VIEW {name} AS SELECT * FROM "
                    + read(f"{LAKE}/bronze/{name}/snapshot/data.parquet"))

    for name, query in GOLD.items():
        con.execute(f"CREATE TABLE {name} AS {query}")
        write(con, f"SELECT * FROM {name}", f"{LAKE}/gold/{name}/data.parquet")
        rows = con.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
        print(f"{name:<30}{rows:>8} rows")

    # Audit row for this month.
    valid = sum(count(con, f"{LAKE}/staged/{n}/{part}") for n in SILVER)
    rejected = sum(count(con, f"{LAKE}/quarantine/{n}/{part}") for n in SILVER)
    total = valid + rejected
    gold_rows = con.execute(
        "SELECT COUNT(*) FROM fact_order_sla "
        f"WHERE strftime(order_purchase_ts, '%Y-%m') = '{month}'").fetchone()[0]
    write(con, f"""SELECT '{month}' AS run_id, '{month}' AS batch_month,
            {total} AS rows_bronze, {rejected} AS rows_quarantined,
            {gold_rows} AS rows_gold,
            CAST({round(valid / total, 4) if total else 'NULL'} AS DOUBLE) AS dq_pass_rate,
            'success' AS status, now() AS completed_at""",
          f"{LAKE}/gold/etl_run_metadata/{part}")
    print(f"etl_run_metadata: {total} in, {rejected} quarantined, {gold_rows} fact rows")


if __name__ == "__main__":
    main()