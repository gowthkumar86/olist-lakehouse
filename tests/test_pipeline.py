"""Run replay -> quality checks -> warehouse on the fixtures, on local disk."""
import os
import subprocess
import sys

import duckdb
import pytest

from dq_checks import check_batch
from replay_batches import SNAPSHOTS, monthly_batch, read

FIXTURES = "data/fixtures"


@pytest.fixture(scope="module")
def month():
    """The month with the most orders in the fixtures."""
    return read(FIXTURES, "orders").order_purchase_timestamp.str[:7].mode()[0]


def test_replay_is_repeatable(month):
    first = monthly_batch(FIXTURES, month, 0.05)
    second = monthly_batch(FIXTURES, month, 0.05)
    for name in first:
        assert first[name].equals(second[name])


def test_no_row_is_lost(month):
    batch = monthly_batch(FIXTURES, month, 0.05)
    for name, (valid, rejected) in check_batch(batch).items():
        assert len(valid) + len(rejected) == len(batch[name])


def test_bad_orders_are_caught(month):
    valid, rejected = check_batch(monthly_batch(FIXTURES, month, 0.05))["orders"]
    assert len(rejected) > 0
    assert valid.order_id.notna().all()
    assert valid.order_id.is_unique


def test_one_fact_row_per_valid_order(month, tmp_path):
    results = check_batch(monthly_batch(FIXTURES, month, 0.05))

    def save(df, path):
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        df.to_parquet(tmp_path / path, index=False)

    part = f"year_month={month}/data.parquet"
    for name, (valid, rejected) in results.items():
        save(valid, f"staged/{name}/{part}")
        save(rejected, f"quarantine/{name}/{part}")
    for name in SNAPSHOTS:
        save(read(FIXTURES, name), f"bronze/{name}/snapshot/data.parquet")

    env = {**os.environ, "LAKE_ROOT": tmp_path.as_posix()}
    command = [sys.executable, "src/build_warehouse.py", "--month", month]
    fact = f"{tmp_path.as_posix()}/gold/fact_order_sla/data.parquet"

    for _ in range(2):  # A rerun must not add rows.
        subprocess.run(command, env=env, check=True)
        rows, orders = duckdb.sql(
            f"SELECT COUNT(*), COUNT(DISTINCT order_id) FROM '{fact}'").fetchall()[0]
        assert rows == orders == len(results["orders"][0])
