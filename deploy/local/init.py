"""Create only the local MinIO bucket and ElasticMQ queue."""
import boto3
from botocore.exceptions import ClientError

s3 = boto3.client("s3", endpoint_url="http://127.0.0.1:19000")
try:
    s3.create_bucket(Bucket="grabpic-local")
except ClientError as exc:
    if exc.response["Error"]["Code"] != "BucketAlreadyOwnedByYou":
        raise
sqs = boto3.client("sqs", endpoint_url="http://127.0.0.1:19324")
sqs.create_queue(QueueName="grabpic-local")
