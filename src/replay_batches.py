"""Cut the Olist CSVs into one month's batch, optionally with bad rows."""
import random

import pandas as pd

CHILDREN = ["order_items", "order_payments", "order_reviews"]
SNAPSHOTS = ["customers", "sellers", "products"]


def read(source, name):
    # Read everything as text: Bronze keeps values as received.
    return pd.read_csv(f"{source}/olist_{name}_dataset.csv", dtype="string")


def pick(df, rate, rng):
    count = max(1, round(len(df) * rate)) if rate > 0 and len(df) else 0
    return rng.sample(list(df.index), count)


def monthly_batch(source, month, corrupt_rate=0.0):
    orders = read(source, "orders")
    orders = orders[orders.order_purchase_timestamp.str.startswith(month)]
    orders = orders.reset_index(drop=True)
    if orders.empty:
        raise ValueError(f"No orders found for {month}")

    batch = {"orders": orders}
    # Child tables follow their order's purchase month.
    for name in CHILDREN:
        df = read(source, name)
        batch[name] = df[df.order_id.isin(orders.order_id)].reset_index(drop=True)

    if corrupt_rate > 0:
        # Seeded by month, so a rerun produces the same bad rows.
        rng = random.Random(month)

        bad = pick(orders, corrupt_rate, rng)
        half = (len(bad) + 1) // 2
        orders = orders.copy()
        orders.loc[bad[:half], "order_delivered_customer_date"] = "2000-01-01 00:00:00"
        orders.loc[bad[half:], "order_id"] = pd.NA
        duplicates = orders.loc[pick(orders, corrupt_rate, rng)]
        batch["orders"] = pd.concat([orders, duplicates], ignore_index=True)

        items = batch["order_items"].copy()
        bad = pick(items, corrupt_rate, rng)
        items.loc[bad, "price"] = "-" + items.loc[bad, "price"]
        batch["order_items"] = items

    return batch