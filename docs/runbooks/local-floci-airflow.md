# Runbook: M0 and M1

## M0: Repo and data

### 1. Folders
Run inside your project folder (where your Airflow `docker-compose.yaml` lives, or copy it in):

```bash
mkdir -p data/raw_archive data/fixtures infra src dags tests docs/concepts docs/runbooks
printf '.env\ndata/raw_archive/\n__pycache__/\n' >> .gitignore
```

Add other folders when a milestone needs them.

### 2. Data
Download "Brazilian E-Commerce Public Dataset by Olist" from Kaggle and unzip the CSVs into `data/raw_archive/`. Check the licence on that page and credit Olist in your README.

### 3. Fixtures
Save as `src/make_fixtures.py` (needs pandas). It samples 1,000 orders and keeps only the rows that belong to them, so joins still work.

```python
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
```

**M0 done when:** the script prints a row count for each file, and running it twice gives the same files.

## M1: Floci and Airflow

### Theory first
- **Floci** is a program that answers AWS API calls on your machine. Your boto3 code stays the same; only the endpoint changes.
- **Docker networking:** inside a container, `localhost` means that container itself. Airflow reaches Floci by its service name, `floci`.

### 1. Compose changes
Add under `services:` in your existing compose file:

```yaml
  floci:
    image: floci/floci:latest   # once it works, pin the version you pulled
    ports:
      - "4566:4566"
    environment:
      FLOCI_HOSTNAME: floci
      FLOCI_STORAGE_MODE: persistent   # the default is memory
    volumes:
      - ./infra/floci-data:/app/data
```

Add these to the `environment:` block your Airflow services share (in the official file, under `x-airflow-common`):

```yaml
    AWS_ENDPOINT_URL: http://floci:4566
    AWS_DEFAULT_REGION: us-east-1
    AWS_ACCESS_KEY_ID: test
    AWS_SECRET_ACCESS_KEY: test
```

Then run `echo 'infra/floci-data/' >> .gitignore` and `docker compose up -d`.

If your compose file defines custom `networks:`, put `floci` on the same one as Airflow.

### 2. Smoke test
Save as `dags/floci_smoke.py` (Airflow 3):

```python
from airflow.sdk import dag, task

@dag(schedule=None, catchup=False)
def floci_smoke():
    @task
    def check():
        import boto3
        s3 = boto3.client("s3")
        names = [b["Name"] for b in s3.list_buckets()["Buckets"]]
        if "olist-lake" not in names:
            s3.create_bucket(Bucket="olist-lake")
        s3.put_object(Bucket="olist-lake", Key="smoke/hello.txt", Body=b"hello")
        body = s3.get_object(Bucket="olist-lake", Key="smoke/hello.txt")["Body"].read()
        assert body == b"hello"

    check()

floci_smoke()
```

Trigger `floci_smoke` from the Airflow UI (unpause it first).

**M1 done when:** the task is green, and still green after `docker compose down` and `up -d`.

### If it fails
| Error | Likely cause |
|---|---|
| Could not connect to endpoint | Floci is not running, or is on another network |
| Unable to locate credentials | Env vars not applied; recreate the containers |
| No module named boto3 | Add `apache-airflow-providers-amazon` to your image |
