from ingest import to_item


def test_maps_event_to_item():
    item = to_item({"dtId": "DT-07", "ts": "2026-12-18T13:00:00.000Z", "type": "grant", "runId": "r-1",
                    "world": "baari", "homeId": "h004", "reason": "granted: 6.2 C", "simMin": 3.0,
                    "loadKva": 81.2, "hotSpotC": 20.1, "source": "sim"}, now_s=1000)
    assert item["PK"] == {"S": "DT#DT-07"}
    assert item["SK"]["S"].startswith("EVT#2026-12-18T13:00:00.000Z#")
    assert item["runId"] == {"S": "r-1"} and item["homeId"] == {"S": "h004"}
    assert item["loadKva"] == {"N": "81.2"}
    assert item["ttl"] == {"N": str(1000 + 7 * 86400)}


def test_optional_fields_are_skipped():
    item = to_item({"dtId": "DT-07", "ts": "t", "type": "trip", "homeId": None})
    assert "homeId" not in item and "runId" not in item
