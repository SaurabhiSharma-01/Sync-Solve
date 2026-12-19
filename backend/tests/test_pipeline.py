"""Integration tests for ingestion, correlation, clock skew, anomalies, and reporting."""

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Isolate tests on a temporary SQLite file inside backend/
TEST_DB = Path(__file__).parent / "_test_timeline.db"
os.environ["TIMELINE_DB_PATH"] = str(TEST_DB)

import db  # noqa: E402
from main import app  # noqa: E402


@pytest.fixture(autouse=True)
def clean_test_db():
    db.DB_PATH = TEST_DB
    if TEST_DB.exists():
        TEST_DB.unlink()
    db.init_db()
    yield
    if TEST_DB.exists():
        TEST_DB.unlink()


def test_full_demo_pipeline():
    client = TestClient(app)

    # 1. Load demo data
    r = client.post("/demo/load")
    assert r.status_code == 200
    payload = r.json()
    assert payload["sources_loaded"] == 5
    assert payload["total_events"] >= 80
    assert payload["total_links"] > 0

    # 2. Verify ambiguous and assumed-year events are flagged
    events = client.get("/events").json()
    flags = {e["flag"] for e in events}
    assert "AMBIGUOUS_DATE" in flags
    assert "ASSUMED_YEAR" in flags
    assert "EPOCH_MS" in flags

    ambiguous = [e for e in events if e["flag"] == "AMBIGUOUS_DATE"]
    assert len(ambiguous) >= 1
    assert len(ambiguous[0]["alternatives"]) == 2
    assert ambiguous[0]["confidence"] == pytest.approx(0.5, abs=0.05)

    # 3. Verify raw record and file:row traceability
    ev_detail = client.get(f"/events/{events[0]['id']}").json()
    assert ev_detail["source_file"]
    assert ev_detail["source_row"] >= 1
    assert isinstance(ev_detail["raw_record"], dict) and len(ev_detail["raw_record"]) > 0

    # 4. Suggest offset for CCTV should detect ~-180s (3 min fast)
    sources = client.get("/sources").json()
    cctv = next(s for s in sources if s["name"] == "cctv_events")
    suggestion = client.get(f"/sources/{cctv['id']}/suggest-offset").json()
    assert suggestion["suggested_offset_seconds"] == pytest.approx(-180.0, abs=15.0)
    assert len(suggestion["matched_pairs"]) >= 1

    # 5. Apply CCTV offset (-180s) and confirm timestamps shift and links recompute
    before_ev = next(e for e in events if e["source_name"] == "cctv_events")
    upd = client.post(f"/sources/{cctv['id']}/offset", json={"clock_offset_seconds": -180}).json()
    assert upd["source"]["clock_offset_seconds"] == -180.0
    after_ev = client.get(f"/events/{before_ev['id']}").json()
    assert after_ev["ts_utc_adjusted"] != before_ev["ts_utc_adjusted"]

    # 6. Verify anomalies contain at least one LOG_GAP and one LOCATION_CONFLICT
    anomalies = client.get("/anomalies").json()
    a_types = {a["type"] for a in anomalies}
    assert "LOG_GAP" in a_types
    assert "LOCATION_CONFLICT" in a_types

    # 7. Verify graph endpoint
    graph = client.get("/graph").json()
    assert len(graph["nodes"]) == len(events)
    assert len(graph["edges"]) > 0

    # 8. Verify HTML report export
    rep_html = client.get("/report?format=html&tz=Asia/Kolkata")
    assert rep_html.status_code == 200
    assert "Raw Timestamp" in rep_html.text
    assert "badge_access.csv" in rep_html.text
