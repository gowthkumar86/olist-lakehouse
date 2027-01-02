# 01. Lakehouse and Medallion

## The problem
Data arrives messy. If you clean it in place and your cleaning code has a bug, the original is gone.

## Data lake, warehouse, lakehouse
- **Data lake:** cheap file storage (S3) holding any file. Flexible, but nothing stops bad data.
- **Data warehouse:** structured tables you query with SQL (Snowflake). Reliable and fast.
- **Lakehouse:** data stays as files in the lake, but you treat it like warehouse tables. Real lakehouses usually add a table format (Iceberg or Delta) for transactions. This project uses plain Parquet, so call it "lakehouse-style" if asked.

## Medallion layers
| Layer | What it holds | In this project |
|---|---|---|
| Bronze | Data as received | Monthly order slices |
| Silver | Cleaned, typed, deduplicated | One correct row per order |
| Gold | Answers to business questions | Late-delivery % by state |
| Quarantine | Rows that failed checks | A delivery dated before its purchase |

Quarantine is not one of the three medallion layers. It is a side path, so bad rows are kept and can be explained.

**Why keep Bronze untouched?** You can always rebuild Silver and Gold from it.

## Parquet and partitioning
- **CSV** stores row by row and has no data types.
- **Parquet** stores column by column, with types. A query needing 2 of 20 columns reads only those 2.
- **Partitioning** means one folder per month (`year_month=2018-01/`). A query for January can skip the other months, and you can rerun January alone.

## Check your understanding
1. You find a bug in your cleaning logic. Which layer do you rebuild from?
2. Why not delete bad rows?
3. What does partitioning by month save you?

Write your answers here before moving on:
