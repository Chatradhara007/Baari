"""GET /config: what the browser needs to subscribe to live frames over MQTT (docs/contracts.md).

The IoT data endpoint is account-specific and has no CloudFormation attribute, so it is looked up
here. Nothing in the response is secret: the identity pool only hands out guest credentials that can
subscribe to the three baari topics and nothing else.
"""
from __future__ import annotations

import json
import os

HEADERS = {"content-type": "application/json", "cache-control": "max-age=300"}
_endpoint: str | None = None


def _iot_endpoint() -> str:
    global _endpoint
    if _endpoint is None:
        import boto3

        _endpoint = boto3.client("iot").describe_endpoint(endpointType="iot:Data-ATS")["endpointAddress"]
    return _endpoint


def build(endpoint: str, region: str, pool_id: str) -> dict:
    return {
        "source": "sim",
        "region": region,
        "iotEndpoint": endpoint,
        "mqttUrl": f"wss://{endpoint}/mqtt",
        "identityPoolId": pool_id,
        "clientIdPrefix": "baari-web-",
        "dtId": os.environ.get("DT_ID", "DT-07"),
        "topics": {
            "telemetry": "baari/dt/{dtId}/telemetry",
            "event": "baari/dt/{dtId}/event",
            "status": "baari/run/{runId}/status",
        },
        "note": "Guest credentials from the identity pool may only subscribe to these topics.",
    }


def handler(event: dict, context: object = None) -> dict:
    body = build(_iot_endpoint(), os.environ["AWS_REGION"], os.environ["IDENTITY_POOL_ID"])
    return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(body)}
