"""Split one month's Bronze data into valid rows and quarantined rows."""
import argparse
import io
import json

import boto3
import pandas as pd

BUCKET = "olist-lake"
STATUSES = ["created", "approved", "invoiced", "processing", "shipped",
            "delivered", "canceled", "unavailable"]


def bad_number(series, low=0, high=float("inf")):
    """True where the value is missing, not a number, or out of range."""
    return ~pd.to_numeric(series, errors="coerce").astype("float64").between(low, high)


def split(df, rules):
    """rules is a list of (reason, mask). A row keeps the first reason that hits."""
    reason = pd.Series(pd.NA, index=df.index, dtype="string")
    for name, mask in rules:
        reason[mask.fillna(False).astype(bool) & reason.isna()] = name
    valid = df[reason.isna()]
    rejected = df[reason.notna()].assign(dq_reason=reason[reason.notna()])
    return valid, rejected


def check_orders(df):
    bought = pd.to_datetime(df.order_purchase_timestamp, errors="coerce")
    delivered = pd.to_datetime(df.order_delivered_customer_date, errors="coerce")
    return split(df, [
        ("null_order_id", df.order_id.isna()),
        ("null_customer_id", df.customer_id.isna()),
        ("bad_purchase_ts", bought.isna()),
        ("delivered_before_purchase", delivered < bought),
        ("unknown_status", ~df.order_status.isin(STATUSES)),
        # The first copy is kept, later copies are rejected.
        ("duplicate_order_id", df.order_id.duplicated()),
    ])


def check_batch(batch):
    orders = check_orders(batch["orders"])
    good_ids = orders[0].order_id

    def orphan(df):
        return ("order_not_valid", ~df.order_id.isin(good_ids))

    items = batch["order_items"]
    payments = batch["order_payments"]
    reviews = batch["order_reviews"]
    return {
        "orders": orders,
        "order_items": split(items, [
            ("null_product_id", items.product_id.isna()),
            ("bad_price", bad_number(items.price)),
            ("bad_freight", bad_number(items.freight_value)),
            orphan(items),
        ]),
        "order_payments": split(payments, [
            ("bad_payment_value", bad_number(payments.payment_value)),
            orphan(payments),
        ]),
        "order_reviews": split(reviews, [
            ("bad_review_score", bad_number(reviews.review_score, 1, 5)),
            orphan(reviews),
        ]),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--month", required=True, help="YYYY-MM")
    month = parser.parse_args().month
    s3 = boto3.client("s3")
    part = f"year_month={month}/data.parquet"

    def load(name):
        body = s3.get_object(Bucket=BUCKET, Key=f"bronze/{name}/{part}")["Body"]
        return pd.read_parquet(io.BytesIO(body.read()))

    def save(df, key):
        buffer = io.BytesIO()
        df.to_parquet(buffer, index=False)
        s3.put_object(Bucket=BUCKET, Key=key, Body=buffer.getvalue())

    names = ["orders", "order_items", "order_payments", "order_reviews"]
    results = check_batch({name: load(name) for name in names})

    summary = {}
    for name, (valid, rejected) in results.items():
        # Both files are written even when empty, so a rerun leaves nothing stale.
        save(valid, f"staged/{name}/{part}")
        save(rejected, f"quarantine/{name}/{part}")
        total = len(valid) + len(rejected)
        summary[name] = {
            "total": total,
            "valid": len(valid),
            "quarantined": len(rejected),
            "pass_rate": round(len(valid) / total, 4) if total else None,
            "reasons": {k: int(v) for k, v in rejected.dq_reason.value_counts().items()},
        }

    text = json.dumps(summary, indent=2)
    s3.put_object(Bucket=BUCKET, Body=text.encode(),
                  Key=f"quarantine/_reports/year_month={month}/summary.json")
    print(text)


if __name__ == "__main__":
    main()