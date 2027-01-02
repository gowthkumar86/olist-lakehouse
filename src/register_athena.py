"""Register the Gold files as Athena tables, then count the rows through Athena."""
import time

import boto3

from build_warehouse import LAKE, connect, read
from sync_supabase import TABLES

DATABASE = "olist"
TYPES = {"VARCHAR": "string", "BIGINT": "bigint", "INTEGER": "int",
         "DOUBLE": "double", "BOOLEAN": "boolean", "DATE": "date",
         "TIMESTAMP": "timestamp", "TIMESTAMP WITH TIME ZONE": "timestamp"}
PARQUET = "org.apache.hadoop.hive.ql.io.parquet"


def columns(con, table):
    pattern = "*/data.parquet" if table == "etl_run_metadata" else "data.parquet"
    rows = con.execute(
        f"DESCRIBE SELECT * FROM {read(f'{LAKE}/gold/{table}/{pattern}')}").fetchall()
    # DECIMAL(p,s) is not in TYPES and only needs lowercasing.
    return [{"Name": r[0], "Type": TYPES.get(r[1], r[1].lower())} for r in rows]


def register(glue, con, table):
    definition = {
        "Name": table,
        "TableType": "EXTERNAL_TABLE",
        "StorageDescriptor": {
            "Columns": columns(con, table),
            "Location": f"{LAKE}/gold/{table}/",
            "InputFormat": f"{PARQUET}.MapredParquetInputFormat",
            "OutputFormat": f"{PARQUET}.MapredParquetOutputFormat",
            "SerdeInfo": {"SerializationLibrary": f"{PARQUET}.serde.ParquetHiveSerDe"},
        },
    }
    try:
        glue.create_table(DatabaseName=DATABASE, TableInput=definition)
    except glue.exceptions.AlreadyExistsException:
        glue.update_table(DatabaseName=DATABASE, TableInput=definition)


def query(athena, sql):
    run_id = athena.start_query_execution(
        QueryString=sql,
        QueryExecutionContext={"Database": DATABASE},
        ResultConfiguration={"OutputLocation": f"{LAKE}/athena-results/"},
    )["QueryExecutionId"]
    for _ in range(300):
        status = athena.get_query_execution(
            QueryExecutionId=run_id)["QueryExecution"]["Status"]
        if status["State"] == "SUCCEEDED":
            result = athena.get_query_results(QueryExecutionId=run_id)
            return result["ResultSet"]["Rows"]
        if status["State"] in ("FAILED", "CANCELLED"):
            raise RuntimeError(status.get("StateChangeReason", status["State"]))
        time.sleep(1)
    raise TimeoutError("Athena query did not finish")


def main():
    glue, athena, con = boto3.client("glue"), boto3.client("athena"), connect()
    try:
        glue.create_database(DatabaseInput={"Name": DATABASE})
    except glue.exceptions.AlreadyExistsException:
        pass
    for table in TABLES:
        register(glue, con, table)
        rows = query(athena, f"SELECT COUNT(*) FROM {table}")
        # The first row is the header.
        print(f"{table:<30}{rows[1]['Data'][0]['VarCharValue']:>8} rows")


if __name__ == "__main__":
    main()