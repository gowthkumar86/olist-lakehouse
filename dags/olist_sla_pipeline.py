"""Bronze -> quality checks -> Silver/Gold, one month per run."""
from datetime import timedelta

import pendulum
from airflow.sdk import Param, dag, task

# A manual "year_month" wins; otherwise use the run's logical date.
MONTH = "{{ params.year_month or logical_date.strftime('%Y-%m') }}"


@dag(
    schedule="@monthly",
    start_date=pendulum.datetime(2017, 1, 1, tz="UTC"),
    catchup=False,
    # Gold is shared by all months, so only one run may write at a time.
    max_active_runs=1,
    default_args={"retries": 2, "retry_delay": timedelta(minutes=1)},
    params={
        "year_month": Param("", type="string", description="YYYY-MM, manual runs"),
        "corrupt_rate": Param(0.05, type="number", minimum=0, maximum=0.5),
    },
)
def olist_sla_pipeline():
    @task.bash
    def ingest_bronze():
        # Exit code 99 marks the task skipped: Olist ends in 2018-10.
        return (f'if [[ "{MONTH}" > "2018-10" ]]; then exit 99; fi; '
                "python /opt/airflow/src/bronze_ingest.py "
                f"--month {MONTH} --corrupt-rate {{{{ params.corrupt_rate }}}}")

    @task.bash
    def validate_and_quarantine():
        return f"python /opt/airflow/src/dq_checks.py --month {MONTH}"

    @task.bash
    def build_warehouse():
        return f"python /opt/airflow/src/build_warehouse.py --month {MONTH}"

    @task.bash
    def sync_to_supabase():
        return "python /opt/airflow/src/sync_supabase.py"

    @task.bash
    def register_athena():
        return "python /opt/airflow/src/register_athena.py"

    (ingest_bronze() >> validate_and_quarantine()
     >> build_warehouse() >> [sync_to_supabase(), register_athena()])


olist_sla_pipeline()