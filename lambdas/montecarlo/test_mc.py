import io
import json

import pytest

import mc
from sim.montecarlo import aggregate as sim_aggregate
from sim.montecarlo import run_seed
from sim.policies import POLICY_NAMES


class FakeS3:
    def __init__(self, page_size: int = 2):
        self.objects: dict[tuple[str, str], bytes] = {}
        self.page_size = page_size

    def put_object(self, Bucket, Key, Body, ContentType):
        assert ContentType == "application/json"
        self.objects[(Bucket, Key)] = Body

    def get_object(self, Bucket, Key):
        return {"Body": io.BytesIO(self.objects[(Bucket, Key)])}

    def list_objects_v2(self, Bucket, Prefix, ContinuationToken=None):
        keys = sorted(k for b, k in self.objects if b == Bucket and k.startswith(Prefix))
        start = int(ContinuationToken or 0)
        page = keys[start:start + self.page_size]
        out = {"Contents": [{"Key": k} for k in page], "IsTruncated": start + self.page_size < len(keys)}
        if out["IsTruncated"]:
            out["NextContinuationToken"] = str(start + self.page_size)
        return out


class FakeDdb:
    def __init__(self):
        self.items: dict[tuple[str, str], dict] = {}

    def put_item(self, TableName, Item):
        self.items[(Item["PK"]["S"], Item["SK"]["S"])] = Item

    def get_item(self, TableName, Key, ConsistentRead=False):
        it = self.items.get((Key["PK"]["S"], Key["SK"]["S"]))
        return {"Item": it} if it else {}

    def scan(self, TableName, FilterExpression, ProjectionExpression, ExpressionAttributeValues,
             ExclusiveStartKey=None):
        rows = [it for (pk, sk), it in sorted(self.items.items()) if pk.startswith("MC#") and sk == "SUMMARY"]
        start = int(ExclusiveStartKey or 0)
        out = {"Items": [{k: it[k] for k in ("studyId", "finishedAt")} for it in rows[start:start + 1]]}
        if start + 1 < len(rows):
            out["LastEvaluatedKey"] = str(start + 1)
        return out


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("BUCKET_NAME", "evidence-bucket")
    monkeypatch.setenv("TABLE_NAME", "baari-test")


def _study(s3, ddb, study_id="mc-test", seeds=(1, 2, 3)):
    outs = [mc.seed({"studyId": study_id, "seed": n}, s3=s3) for n in seeds]
    return outs, mc.aggregate({"studyId": study_id, "seeds": len(seeds)}, s3=s3, ddb=ddb)


def test_seed_writes_one_json_per_seed_with_the_sim_record():
    s3 = FakeS3()
    out = mc.seed({"studyId": "mc-test", "seed": 7}, s3=s3)
    assert out == {"seed": 7, "s3Key": "mc/mc-test/seed-0007.json"}
    rec = json.loads(s3.objects[("evidence-bucket", out["s3Key"])])
    assert rec["source"] == "sim" and rec["studyId"] == "mc-test"
    assert rec["metrics"] == run_seed(7)["metrics"]


def test_seed_rejects_bad_study_ids():
    with pytest.raises(ValueError):
        mc.seed({"studyId": "../etc", "seed": 1}, s3=FakeS3())


def test_aggregate_reads_every_page_and_writes_the_contract_summary():
    s3, ddb = FakeS3(page_size=2), FakeDdb()
    _, out = _study(s3, ddb, seeds=(1, 2, 3, 4, 5))
    assert out["seeds"] == 5 and out["seedsRequested"] == 5
    item = ddb.items[("MC#mc-test", "SUMMARY")]
    assert item["s3Prefix"]["S"] == "mc/mc-test/"
    assert item["source"]["S"] == "sim"
    table = json.loads(item["table"]["S"])
    assert table == sim_aggregate([run_seed(n) for n in (1, 2, 3, 4, 5)])
    runs = json.loads(item["runs"]["S"])
    assert [r["seed"] for r in runs] == [1, 2, 3, 4, 5]


def test_aggregate_fails_loudly_with_no_seed_results():
    with pytest.raises(RuntimeError):
        mc.aggregate({"studyId": "empty", "seeds": 1000}, s3=FakeS3(), ddb=FakeDdb())


def test_evidence_returns_contract_shape_for_latest_and_named_study():
    s3, ddb = FakeS3(), FakeDdb()
    _study(s3, ddb, "mc-a", seeds=(1, 2))
    _study(s3, ddb, "mc-b", seeds=(3, 4, 5))

    res = mc.evidence({}, ddb=ddb)
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert set(body) - {"headline"} == {"source", "studyId", "seeds", "table", "byAdoption"}
    assert sum(g["n"] for g in body["byAdoption"].values()) == 3
    for g in body["byAdoption"].values():
        assert set(g["table"]) == set(POLICY_NAMES)
    assert body["source"] == "sim" and body["studyId"] == "mc-b" and body["seeds"] == 3
    assert set(body["table"]) == set(POLICY_NAMES)
    assert set(body["table"]["baari"]["peakPct"]) == {"mean", "p05", "p95"}
    with_runs = json.loads(mc.evidence({"queryStringParameters": {"runs": "1"}}, ddb=ddb)["body"])
    assert with_runs["runs"][0] == {"seed": 3, "s3Key": "mc/mc-b/seed-0003.json"}

    named = json.loads(mc.evidence({"queryStringParameters": {"studyId": "mc-a"}}, ddb=ddb)["body"])
    assert named["studyId"] == "mc-a" and named["seeds"] == 2


def test_evidence_errors():
    ddb = FakeDdb()
    assert mc.evidence({}, ddb=ddb)["statusCode"] == 404
    assert mc.evidence({"queryStringParameters": {"studyId": "nope"}}, ddb=ddb)["statusCode"] == 404
    assert mc.evidence({"queryStringParameters": {"studyId": "bad id!"}}, ddb=ddb)["statusCode"] == 400


def test_state_machine_fans_out_1000_seeds_then_aggregates():
    from pathlib import Path

    asl = json.loads((Path(__file__).parents[2] / "statemachines" / "montecarlo.asl.json").read_text())
    states = asl["States"]
    assert states["Prepare"]["Parameters"]["seedList.$"] == "States.ArrayRange(1, 1000, 1)"
    assert states["Prepare"]["Parameters"]["seeds"] == 1000
    run = states["RunSeeds"]
    assert run["ItemProcessor"]["ProcessorConfig"]["Mode"] == "DISTRIBUTED"
    assert set(run["ItemSelector"]) == {"studyId.$", "seed.$"}  # what mc.seed reads
    assert run["ResultPath"] is None and run["Next"] == "Aggregate"
    assert set(states["Aggregate"]["Parameters"]["Payload"]) == {"studyId.$", "seeds.$"}


def test_evidence_headline_comes_from_the_studys_30pct_evenings():
    from sim.montecarlo import draw_scenario

    seeds = [n for n in range(1, 60) if draw_scenario(n).adoption_pct == 30.0][:4]
    s3, ddb = FakeS3(), FakeDdb()
    _study(s3, ddb, "mc-h", seeds=tuple(seeds))
    h = json.loads(mc.evidence({}, ddb=ddb)["body"])["headline"]
    assert h["adoptionPct"] == 30.0 and h["evenings"] == len(seeds)
    recs = [run_seed(n) for n in seeds]
    want = round(100.0 * sum(r["metrics"]["baari"]["trips"] > 0 for r in recs) / len(recs), 1)
    assert h["tripRatePct"]["baari"] == want


def test_old_studies_without_headline_still_serve():
    s3, ddb = FakeS3(), FakeDdb()
    _study(s3, ddb, "mc-old", seeds=(1,))
    item = ddb.items[("MC#mc-old", "SUMMARY")]
    item.pop("headline", None)
    assert "headline" not in json.loads(mc.evidence({}, ddb=ddb)["body"])
