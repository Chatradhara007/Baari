import json

import validation as lam
from sim import validation as sv


class FakeDdb:
    def __init__(self):
        self.items = {}

    def get_item(self, TableName, Key):
        k = (Key["PK"]["S"], Key["SK"]["S"])
        return {"Item": self.items[k]} if k in self.items else {}

    def put_item(self, TableName, Item):
        self.items[(Item["PK"]["S"], Item["SK"]["S"])] = Item


def test_handler_runs_checks_and_caches_the_sweep(monkeypatch):
    monkeypatch.setenv("TABLE_NAME", "t")
    calls = []
    monkeypatch.setattr(lam, "sensitivity", lambda seeds: calls.append(seeds) or {"cells": [], "source": "sim"})
    ddb = FakeDdb()
    first = json.loads(lam.handler({}, ddb=ddb)["body"])
    second = json.loads(lam.handler({}, ddb=ddb)["body"])
    assert calls == [lam.SEEDS_PER_CELL]
    assert first["sensitivity"]["cached"] is False and second["sensitivity"]["cached"] is True
    v = first["validation"]
    assert first["source"] == "sim" and v["passed"] == v["total"] >= 9


def test_every_scored_check_passes_and_info_rows_are_unscored():
    v = sv.validate()
    for c in v["checks"]:
        assert c["pass"] in (True, None), c
    assert any(c["pass"] is None for c in v["checks"])


def test_sensitivity_shape_small():
    s = sv.sensitivity(seeds=1)
    assert len(s["cells"]) == len(sv.TEMPS_C) * len(sv.CUTS_H) * len(sv.ADOPTIONS)
    assert set(s["cells"][0]["tripRate"]) == {"uncontrolled", "stagger", "roundrobin", "baari"}
