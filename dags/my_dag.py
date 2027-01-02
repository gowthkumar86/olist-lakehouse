from airflow.sdk import dag, task

@dag(schedule=None)
def my_dag():
    @task
    def hello():
        print("hello")

    hello()

my_dag()  # without this line, the DAG won't appear