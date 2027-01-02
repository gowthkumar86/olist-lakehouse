# Runbook: Airflow operations

All commands are for Git Bash, run from the folder with the compose file.

## Run one month
```bash
docker compose exec airflow-scheduler airflow dags trigger olist_sla_pipeline --conf '{"year_month":"2018-01"}'
```
Unpause the DAG first. In the UI, use **Trigger** and fill in `year_month`.

## Backfill three months
```bash
docker compose exec airflow-scheduler airflow backfill create --dag-id olist_sla_pipeline \
  --from-date 2018-01-01 --to-date 2018-03-01 --max-active-runs 1
```
Keep `--max-active-runs 1`: every run rewrites the same Gold files.

## Rerun months already backfilled
Add `--reprocess-behavior completed` to the backfill command.

## When a task fails
1. In the UI, open the run, click the red task, read its log from the bottom.
2. Fix the cause.
3. **Clear** the task. It and the tasks after it run again.