"""Integration tests for multi-case management, isolation, correlation, clock skew, anomalies, and reporting."""

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TEST_DB = Path(__file__).parent / "_test_timeline.db"
os.environ["TIMELINE_DB_PATH"] = str(TEST_DB)

import db  # noqa: E402
from main import app, on_startup  # noqa: E402


@pytest.fixture(autouse=True)
def clean_test_db():
    db.DB_PATH = TEST_DB
    if TEST_DB.exists():
        TEST_DB.unlink()
    db.init_db()
    yield
    if TEST_DB.exists():
        TEST_DB.unlink()


def test_startup_loads_demo_data_only_when_database_is_empty():
    on_startup()

    with db.get_conn() as conn:
        cases = conn.execute("SELECT name FROM cases").fetchall()
        event_count = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]

    assert [row["name"] for row in cases] == ["Demo case"]
    assert event_count > 0

    on_startup()
    with db.get_conn() as conn:
        assert conn.execute("SELECT COUNT(*) FROM cases").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM events").fetchone()[0] == event_count


def test_full_multi_case_pipeline():
    client = TestClient(app)

    # 1. Create two separate cases
    c1 = client.post("/cases", json={"name": "Server room breach"}).json()
    c2 = client.post("/cases", json={"name": "Empty inquiry"}).json()
    assert c1["status"] == "empty"
    assert c2["status"] == "empty"

    # 2. Load demo data ONLY into case 1
    r = client.post(f"/cases/{c1['id']}/demo/load")
    assert r.status_code == 200
    payload = r.json()
    assert payload["sources_loaded"] == 5
    assert payload["total_events"] >= 80
    assert payload["total_links"] > 0

    # Verify strict isolation: case 2 has zero events
    assert client.get(f"/cases/{c2['id']}/events").json() == []
    assert client.get(f"/cases/{c2['id']}/sources").json() == []

    # Case 1 status becomes in_review
    c1_after = client.get(f"/cases/{c1['id']}").json()
    assert c1_after["status"] == "in_review"

    # 3. Verify ambiguous and assumed-year flags
    events = client.get(f"/cases/{c1['id']}/events").json()
    flags = {e["flag"] for e in events}
    assert "AMBIGUOUS_DATE" in flags
    assert "ASSUMED_YEAR" in flags
    assert "EPOCH_MS" in flags

    ambiguous = [e for e in events if e["flag"] == "AMBIGUOUS_DATE"]
    assert len(ambiguous) >= 1
    assert len(ambiguous[0]["alternatives"]) == 2

    # Resolve ambiguous date for case 1
    chosen = ambiguous[0]["alternatives"][0]
    res_d = client.post(
        f"/cases/{c1['id']}/events/{ambiguous[0]['id']}/resolve-date",
        json={"ts_utc": chosen["ts_utc"], "label": "3 April"},
    )
    assert res_d.status_code == 200
    assert res_d.json()["event"]["flag"] == "RESOLVED_BY_USER"

    # 4. Suggest & apply CCTV offset inside case 1
    sources = client.get(f"/cases/{c1['id']}/sources").json()
    cctv = next(s for s in sources if s["name"] == "cctv_events")
    suggestion = client.get(f"/cases/{c1['id']}/sources/{cctv['id']}/suggest-offset").json()
    assert suggestion["suggested_offset_seconds"] == pytest.approx(-180.0, abs=15.0)

    upd = client.post(
        f"/cases/{c1['id']}/sources/{cctv['id']}/offset",
        json={"clock_offset_seconds": -180},
    ).json()
    assert upd["source"]["clock_offset_seconds"] == -180.0

    # 5. Anomalies check
    anomalies = client.get(f"/cases/{c1['id']}/anomalies").json()
    a_types = {a["type"] for a in anomalies}
    assert "LOG_GAP" in a_types
    assert "LOCATION_CONFLICT" in a_types

    # 6. Export report marks case status as report_ready
    rep_html = client.get(f"/cases/{c1['id']}/report?format=html&tz=Asia/Kolkata")
    assert rep_html.status_code == 200
    assert "Sync&amp;Solve · Case file" in rep_html.text
    assert client.get(f"/cases/{c1['id']}").json()["status"] == "report_ready"

    # 7. Rename & update last_page
    renamed = client.patch(f"/cases/{c1['id']}", json={"name": "Case Alpha", "last_page": "timeline"}).json()
    assert renamed["name"] == "Case Alpha"
    assert renamed["last_page"] == "timeline"

    # 8. Duplicate copies all data independently
    dup = client.post(f"/cases/{c1['id']}/duplicate").json()
    assert dup["id"] != c1["id"]
    assert dup["event_count"] == len(events)
    assert "(copy)" in dup["name"]

    # 9. Soft delete & restore (10-second Undo)
    del_res = client.delete(f"/cases/{dup['id']}")
    assert del_res.status_code == 200
    visible_ids = {c["id"] for c in client.get("/cases").json()}
    assert dup["id"] not in visible_ids

    restored = client.post(f"/cases/{dup['id']}/restore")
    assert restored.status_code == 200
    visible_ids_after = {c["id"] for c in client.get("/cases").json()}
    assert dup["id"] in visible_ids_after
