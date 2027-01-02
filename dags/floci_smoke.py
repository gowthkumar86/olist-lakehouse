from airflow.sdk import dag, task
import boto3


@dag(schedule=None, catchup=False)
def floci_smoke():
    @task
    def check():
        s3 = boto3.client("s3")
        names = [b["Name"] for b in s3.list_buckets()["Buckets"]]
        if "olist-lake" not in names:
            s3.create_bucket(Bucket="olist-lake")
        s3.put_object(Bucket="olist-lake", Key="smoke/hello.txt", Body=b"hello")
        body = s3.get_object(Bucket="olist-lake", Key="smoke/hello.txt")["Body"].read()
        assert body == b"hello"

    check()

floci_smoke()