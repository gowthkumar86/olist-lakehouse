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
