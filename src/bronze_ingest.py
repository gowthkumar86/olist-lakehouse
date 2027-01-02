"""Upload one month's batch to Bronze as Parquet."""
import argparse
import io

import boto3

from replay_batches import SNAPSHOTS, monthly_batch, read

BUCKET = "olist-lake"


def upload(s3, df, key):
    buffer = io.BytesIO()
    df.to_parquet(buffer, index=False)
    # Same key every run, so a rerun overwrites instead of adding a file.
    s3.put_object(Bucket=BUCKET, Key=key, Body=buffer.getvalue())
    print(f"{len(df):>7} rows -> s3://{BUCKET}/{key}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--month", required=True, help="YYYY-MM, e.g. 2018-01")
    parser.add_argument("--corrupt-rate", type=float, default=0.0)
    parser.add_argument("--source", default="/opt/airflow/data/raw_archive")
    args = parser.parse_args()

    s3 = boto3.client("s3")
    batch = monthly_batch(args.source, args.month, args.corrupt_rate)
    for name, df in batch.items():
        upload(s3, df, f"bronze/{name}/year_month={args.month}/data.parquet")

    # These tables have no month, so they are stored as one full copy.
    for name in SNAPSHOTS:
        upload(s3, read(args.source, name), f"bronze/{name}/snapshot/data.parquet")


if __name__ == "__main__":
    main()