import pandas as pd

RAW, OUT = "data/raw_archive", "data/fixtures"

def read(name):
    return pd.read_csv(f"{RAW}/olist_{name}_dataset.csv", dtype=str)

def write(df, name):
    df.to_csv(f"{OUT}/olist_{name}_dataset.csv", index=False)
    print(name, len(df))

orders = read("orders").sample(1000, random_state=42)
write(orders, "orders")

items = read("order_items")
items = items[items.order_id.isin(orders.order_id)]
write(items, "order_items")

for name in ["order_payments", "order_reviews"]:
    df = read(name)
    write(df[df.order_id.isin(orders.order_id)], name)

for name, key, source in [("customers", "customer_id", orders),
                          ("sellers", "seller_id", items),
                          ("products", "product_id", items)]:
    df = read(name)
    write(df[df[key].isin(source[key])], name)