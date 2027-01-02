# Olist SLA Lakehouse

A pipeline that answers where and why marketplace orders arrive late, using the public Olist Brazilian e-commerce dataset (credit: Olist, via Kaggle).

```mermaid
flowchart LR
  CSV[Olist CSVs] --> B[Bronze]
  B --> Q{Quality checks}
  Q -->|fail| X[Quarantine]
  Q -->|pass| S[Silver] --> G[Gold]
  G --> PG[(Supabase)] --> UI[Dashboard]
  G --> A[Athena]
```

Airflow runs the steps monthly. Files live in S3, emulated locally by Floci.

## Quickstart
1. Put the Olist CSVs in `data/raw_archive/`.
2. Set `SUPABASE_DB_URL` in `.env`.
3. `docker compose up -d`
4. In Airflow, trigger `olist_sla_pipeline` with `year_month` = `2018-01`.

## Dashboard
1. Run `supabase_read_access.sql` once in the Supabase SQL Editor so the `anon` role has read-only `SELECT` access on `mart_daily_sla_summary`, `mart_seller_performance`, `mart_category_delay_drivers`, `etl_run_metadata`, `dim_sellers` (`seller_id`, `city`, `state` only), and `dim_products`. `fact_order_sla`, `fact_order_items`, and `dim_customers` (PII) remain private.
2. Copy `dashboard/.env.example` to `dashboard/.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (use only the public `anon` / publishable key — never the `service_role` key or database password).
3. Run `npm --prefix dashboard install && npm --prefix dashboard run dev` (and `npm --prefix dashboard test` for unit tests).

## Tests
`pip install -r requirements-dev.txt`, then `pytest`.

## Local versus cloud
| Here | In production | What differs |
|---|---|---|
| Floci S3 | AWS S3 | No real IAM, encryption or scale |
| Floci Athena (DuckDB) | AWS Athena | SQL engine behaviour and cost |
| Plain Parquet | Iceberg or Delta | No table transactions |

## Limits
- Bad rows are injected on purpose to exercise the quality checks.
- Gold is rebuilt from all of Silver on every run.
- `snowflake_loader.sql` has not been run.
