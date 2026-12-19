"""FastAPI backend for Sync&Solve."""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel

from correlator import detect_anomalies, is_continuous_source, rebuild_links, suggest_offset_for_source
from db import (
    apply_offset_to_iso,
    fetch_existing_context_dates,
    get_conn,
    get_or_create_entity,
    get_or_create_source,
    init_db,
    recompute_source_adjusted_timestamps,
    reset_db,
    serialize_event_row,
)
from extractor import extract_entities
from normalizer import extract_context_dates, normalize
from parsers.csv_parser import parse_csv_bytes
from parsers.json_parser import parse_json_bytes
from report import build_html_report, build_pdf_report

SAMPLE_DATA_DIR = Path(__file__).parent / "sample_data"

DEMO_SOURCES = [
    {"filename": "badge_access.csv", "name": "badge_access", "type": "badge", "default_tz": "Asia/Kolkata"},
    {"filename": "firewall.json", "name": "firewall", "type": "firewall", "default_tz": "UTC"},
    {"filename": "cctv_events.csv", "name": "cctv_events", "type": "cctv", "default_tz": "UTC"},
    {"filename": "auth_syslog.csv", "name": "auth_syslog", "type": "syslog", "default_tz": "Asia/Kolkata"},
    {"filename": "phone_records.json", "name": "phone_records", "type": "phone", "default_tz": "Asia/Kolkata"},
]

# Global configurable correlation window (updated via /correlate or /sources/{id}/offset)
CORRELATION_CONFIG = {"window_minutes": 5.0}

app = FastAPI(
    title="Sync&Solve API",
    version="1.0.0",
    description="Sync the clocks. Solve the case. Converts mixed logs to one clock, scores certainty, aligns device clocks, and connects evidence.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class OffsetPayload(BaseModel):
    clock_offset_seconds: float
    window_minutes: Optional[float] = None


class CorrelatePayload(BaseModel):
    window_minutes: float = 5.0


class ResolveDatePayload(BaseModel):
    ts_utc: str
    label: Optional[str] = None


@app.on_event("startup")
def on_startup() -> None:
    init_db()


def _ingest_records(
    filename: str,
    content: bytes,
    source_name: str,
    source_type: str,
    default_tz: str,
) -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext == ".csv":
        records = parse_csv_bytes(content, source_type=source_type)
    elif ext in (".json", ".jsonl", ".ndjson"):
        records = parse_json_bytes(content, source_type=source_type)
    else:
        # Attempt JSON first, then CSV
        stripped = content.lstrip()
        if stripped.startswith((b"[", b"{")):
            records = parse_json_bytes(content, source_type=source_type)
        else:
            records = parse_csv_bytes(content, source_type=source_type)

    if not records:
        raise HTTPException(status_code=400, detail=f"No valid records found in {filename}.")

    with get_conn() as conn:
        source = get_or_create_source(conn, source_name, source_type, default_tz)
        src_id = int(source["id"])
        offset_sec = float(source["clock_offset_seconds"])

        # Two-pass context collection: combine existing DB high-confidence dates + this batch
        db_dates, db_ref_year = fetch_existing_context_dates(conn)
        raw_timestamps = [r["raw_timestamp"] for r in records]
        batch_dates, batch_ref_year = extract_context_dates(raw_timestamps, source_default_tz=default_tz)
        combined_dates = db_dates + batch_dates
        ref_year = db_ref_year or batch_ref_year

        inserted_ids: list[int] = []
        flagged_count = 0

        for rec in records:
            norm = normalize(
                rec["raw_timestamp"],
                source_default_tz=default_tz,
                context_dates=combined_dates,
                reference_year=ref_year,
            )
            if norm["flag"] not in ("OK", "EPOCH_MS", "EPOCH_US"):
                flagged_count += 1

            ts_orig = norm["ts_utc"]
            ts_adj = apply_offset_to_iso(ts_orig, offset_sec)

            cur = conn.execute(
                """
                INSERT INTO events (
                    source_id, source_file, source_row, raw_timestamp,
                    ts_utc_original, ts_utc_adjusted, confidence, flag,
                    interpretation, alternatives_json, description, raw_record_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    src_id,
                    filename,
                    int(rec["source_row"]),
                    rec["raw_timestamp"],
                    ts_orig,
                    ts_adj,
                    float(norm["confidence"]),
                    norm["flag"],
                    norm["interpretation"],
                    json.dumps(norm["alternatives"]),
                    rec["description"],
                    json.dumps(rec["raw_record"]),
                ),
            )
            ev_id = int(cur.lastrowid)
            inserted_ids.append(ev_id)

            entities = extract_entities(
                rec["mapped_entities"],
                text_blob=rec["description"],
                raw_record=rec["raw_record"],
            )
            for etype, eval_ in entities:
                ent_id = get_or_create_entity(conn, etype, eval_)
                conn.execute(
                    "INSERT OR IGNORE INTO event_entities (event_id, entity_id) VALUES (?, ?)",
                    (ev_id, ent_id),
                )

        # Back-fill syslog events from earlier uploads if this batch introduced a reference year
        link_count = rebuild_links(conn, window_minutes=CORRELATION_CONFIG["window_minutes"])

    return {
        "source": source,
        "source_file": filename,
        "ingested_count": len(inserted_ids),
        "flagged_count": flagged_count,
        "link_count": link_count,
    }


def _fetch_entity_map(conn) -> dict[int, list[dict[str, str]]]:
    rows = conn.execute(
        """
        SELECT ee.event_id, en.type, en.value
        FROM event_entities ee
        JOIN entities en ON en.id = ee.entity_id
        ORDER BY en.type, en.value
        """
    ).fetchall()
    ent_map: dict[int, list[dict[str, str]]] = defaultdict(list)
    for r in rows:
        ent_map[int(r["event_id"])].append({"type": r["type"], "value": r["value"]})
    return ent_map


def _query_events(
    source: Optional[str] = None,
    entity: Optional[str] = None,
    ts_from: Optional[str] = None,
    ts_to: Optional[str] = None,
    min_confidence: Optional[float] = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if source and source.strip():
        if source.strip().isdigit():
            clauses.append("e.source_id = ?")
            params.append(int(source.strip()))
        else:
            clauses.append("LOWER(s.name) = LOWER(?)")
            params.append(source.strip())

    if min_confidence is not None:
        clauses.append("e.confidence >= ?")
        params.append(float(min_confidence))

    if ts_from and ts_from.strip():
        clauses.append("e.ts_utc_adjusted >= ?")
        params.append(ts_from.strip())

    if ts_to and ts_to.strip():
        clauses.append("e.ts_utc_adjusted <= ?")
        params.append(ts_to.strip())

    if entity and entity.strip():
        ent_filter = entity.strip()
        if ":" in ent_filter:
            e_type, e_val = ent_filter.split(":", 1)
            clauses.append(
                """EXISTS (
                    SELECT 1 FROM event_entities ee2
                    JOIN entities en2 ON en2.id = ee2.entity_id
                    WHERE ee2.event_id = e.id AND LOWER(en2.type) = LOWER(?) AND LOWER(en2.value) LIKE LOWER(?)
                )"""
            )
            params.extend([e_type.strip(), f"%{e_val.strip()}%"])
        else:
            clauses.append(
                """EXISTS (
                    SELECT 1 FROM event_entities ee2
                    JOIN entities en2 ON en2.id = ee2.entity_id
                    WHERE ee2.event_id = e.id AND LOWER(en2.value) LIKE LOWER(?)
                )"""
            )
            params.append(f"%{ent_filter}%")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT e.*, s.name AS source_name, s.type AS source_type,
               s.default_tz AS source_default_tz, s.clock_offset_seconds
        FROM events e
        JOIN sources s ON s.id = e.source_id
        {where_sql}
        ORDER BY COALESCE(e.ts_utc_adjusted, '9999-12-31T23:59:59+00:00') ASC, e.id ASC
    """

    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
        ent_map = _fetch_entity_map(conn)
        return [serialize_event_row(r, ent_map.get(int(r["id"]), [])) for r in rows]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/upload")
async def upload_log(
    file: UploadFile = File(...),
    source_type: str = Form("generic"),
    default_timezone: str = Form("UTC"),
    source_name: Optional[str] = Form(None),
) -> dict[str, Any]:
    content = await file.read()
    filename = file.filename or "uploaded_log"
    derived_name = (source_name or Path(filename).stem).strip() or "uploaded_source"
    return _ingest_records(filename, content, derived_name, source_type.strip(), default_timezone.strip())


@app.post("/demo/load")
def load_demo_data() -> dict[str, Any]:
    """Reset the database and load all 5 fictional incident log files."""
    if not SAMPLE_DATA_DIR.exists():
        raise HTTPException(status_code=500, detail="sample_data directory not found.")

    reset_db()
    CORRELATION_CONFIG["window_minutes"] = 5.0
    results = []
    # Load high-confidence explicit-date sources first so syslog infers year=2026 deterministically
    for item in DEMO_SOURCES:
        fpath = SAMPLE_DATA_DIR / item["filename"]
        if not fpath.exists():
            continue
        res = _ingest_records(
            filename=item["filename"],
            content=fpath.read_bytes(),
            source_name=item["name"],
            source_type=item["type"],
            default_tz=item["default_tz"],
        )
        results.append(res)

    with get_conn() as conn:
        total_events = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
        total_links = conn.execute("SELECT COUNT(*) FROM links").fetchone()[0]
        anomalies = detect_anomalies(conn)

    return {
        "status": "loaded",
        "sources_loaded": len(results),
        "total_events": int(total_events),
        "total_links": int(total_links),
        "anomaly_count": len(anomalies),
        "details": results,
    }


@app.delete("/reset")
def reset_all() -> dict[str, str]:
    reset_db()
    return {"status": "cleared"}


@app.get("/sources")
def list_sources() -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.*, COUNT(e.id) AS event_count
            FROM sources s
            LEFT JOIN events e ON e.source_id = s.id
            GROUP BY s.id
            ORDER BY s.id ASC
            """
        ).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            item["continuous"] = is_continuous_source(item["name"], item["type"])
            result.append(item)
        return result


@app.post("/sources/{source_id}/offset")
def set_source_offset(source_id: int, payload: OffsetPayload) -> dict[str, Any]:
    with get_conn() as conn:
        src = conn.execute("SELECT * FROM sources WHERE id = ?", (source_id,)).fetchone()
        if not src:
            raise HTTPException(status_code=404, detail=f"Source {source_id} not found.")

        updated_events = recompute_source_adjusted_timestamps(conn, source_id, payload.clock_offset_seconds)
        window = payload.window_minutes if payload.window_minutes is not None else CORRELATION_CONFIG["window_minutes"]
        CORRELATION_CONFIG["window_minutes"] = float(window)
        link_count = rebuild_links(conn, window_minutes=CORRELATION_CONFIG["window_minutes"])
        anomalies = detect_anomalies(conn)
        updated_src = dict(conn.execute("SELECT * FROM sources WHERE id = ?", (source_id,)).fetchone())

    return {
        "source": updated_src,
        "updated_events": updated_events,
        "link_count": link_count,
        "anomaly_count": len(anomalies),
    }


@app.get("/sources/{source_id}/suggest-offset")
def get_suggested_offset(source_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        try:
            return suggest_offset_for_source(conn, source_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))


@app.post("/correlate")
def trigger_recorrelate(payload: CorrelatePayload) -> dict[str, Any]:
    CORRELATION_CONFIG["window_minutes"] = max(1.0, float(payload.window_minutes))
    with get_conn() as conn:
        link_count = rebuild_links(conn, window_minutes=CORRELATION_CONFIG["window_minutes"])
    return {
        "window_minutes": CORRELATION_CONFIG["window_minutes"],
        "link_count": link_count,
    }


@app.get("/entities")
def list_entities() -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT en.id, en.type, en.value, COUNT(ee.event_id) AS event_count
            FROM entities en
            LEFT JOIN event_entities ee ON ee.entity_id = en.id
            GROUP BY en.id
            ORDER BY event_count DESC, en.type ASC, en.value ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


@app.get("/events")
def get_events(
    source: Optional[str] = Query(None),
    entity: Optional[str] = Query(None),
    from_ts: Optional[str] = Query(None, alias="from"),
    to_ts: Optional[str] = Query(None, alias="to"),
    min_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
) -> list[dict[str, Any]]:
    return _query_events(source=source, entity=entity, ts_from=from_ts, ts_to=to_ts, min_confidence=min_confidence)


@app.get("/events/{event_id}")
def get_event_detail(event_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ?
            """,
            (event_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Event {event_id} not found.")
        ent_rows = conn.execute(
            """
            SELECT en.type, en.value FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            WHERE ee.event_id = ?
            ORDER BY en.type, en.value
            """,
            (event_id,),
        ).fetchall()
        entities = [{"type": r["type"], "value": r["value"]} for r in ent_rows]
        event_obj = serialize_event_row(row, entities)

        link_rows = conn.execute(
            """
            SELECT l.*, ea.description AS a_desc, eb.description AS b_desc,
                   sa.name AS a_source, sb.name AS b_source
            FROM links l
            JOIN events ea ON ea.id = l.event_a
            JOIN events eb ON eb.id = l.event_b
            JOIN sources sa ON sa.id = ea.source_id
            JOIN sources sb ON sb.id = eb.source_id
            WHERE l.event_a = ? OR l.event_b = ?
            ORDER BY l.strength DESC
            """,
            (event_id, event_id),
        ).fetchall()
        related_links = []
        for lr in link_rows:
            other_id = lr["event_b"] if lr["event_a"] == event_id else lr["event_a"]
            other_desc = lr["b_desc"] if lr["event_a"] == event_id else lr["a_desc"]
            other_src = lr["b_source"] if lr["event_a"] == event_id else lr["a_source"]
            related_links.append(
                {
                    "id": lr["id"],
                    "other_event_id": other_id,
                    "other_source": other_src,
                    "other_description": other_desc,
                    "reason": lr["reason"],
                    "strength": lr["strength"],
                }
            )
        event_obj["links"] = related_links
        return event_obj


@app.get("/graph")
def get_graph(
    source: Optional[str] = Query(None),
    entity: Optional[str] = Query(None),
    from_ts: Optional[str] = Query(None, alias="from"),
    to_ts: Optional[str] = Query(None, alias="to"),
    min_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
) -> dict[str, Any]:
    events = _query_events(source=source, entity=entity, ts_from=from_ts, ts_to=to_ts, min_confidence=min_confidence)
    visible_ids = {int(ev["id"]) for ev in events}

    with get_conn() as conn:
        link_rows = conn.execute("SELECT * FROM links ORDER BY strength DESC, id ASC").fetchall()

    nodes = []
    for ev in events:
        nodes.append(
            {
                "id": str(ev["id"]),
                "event_id": ev["id"],
                "source_id": ev["source_id"],
                "source_name": ev["source_name"],
                "source_type": ev["source_type"],
                "label": (ev["description"][:42] + "…") if len(ev["description"]) > 43 else ev["description"],
                "description": ev["description"],
                "ts_utc_adjusted": ev["ts_utc_adjusted"],
                "raw_timestamp": ev["raw_timestamp"],
                "confidence": ev["confidence"],
                "flag": ev["flag"],
                "entities": ev["entities"],
            }
        )

    edges = []
    for lr in link_rows:
        if int(lr["event_a"]) in visible_ids and int(lr["event_b"]) in visible_ids:
            edges.append(
                {
                    "id": f"link-{lr['id']}",
                    "source": str(lr["event_a"]),
                    "target": str(lr["event_b"]),
                    "reason": lr["reason"],
                    "strength": float(lr["strength"]),
                }
            )

    return {
        "nodes": nodes,
        "edges": edges,
        "window_minutes": CORRELATION_CONFIG["window_minutes"],
    }


@app.get("/anomalies")
def get_anomalies(
    gap_minutes: float = Query(10.0, ge=1.0, le=120.0),
    conflict_minutes: float = Query(3.0, ge=0.5, le=60.0),
) -> list[dict[str, Any]]:
    with get_conn() as conn:
        return detect_anomalies(conn, gap_threshold_minutes=gap_minutes, conflict_window_minutes=conflict_minutes)


@app.post("/events/{event_id}/resolve-date")
def resolve_ambiguous_date(event_id: int, payload: ResolveDatePayload) -> dict[str, Any]:
    """Save the investigator's chosen candidate UTC date for an ambiguous event."""
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ?
            """,
            (event_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Event {event_id} not found.")

        chosen_label = (payload.label or payload.ts_utc).strip()
        ts_orig = payload.ts_utc.strip()
        ts_adj = apply_offset_to_iso(ts_orig, float(row["clock_offset_seconds"]))
        note = f"Chosen by reviewer as {chosen_label} (previously ambiguous date)."

        conn.execute(
            """
            UPDATE events
            SET ts_utc_original = ?,
                ts_utc_adjusted = ?,
                confidence = 0.85,
                flag = 'RESOLVED_BY_USER',
                interpretation = ?
            WHERE id = ?
            """,
            (ts_orig, ts_adj, note, event_id),
        )
        link_count = rebuild_links(conn, window_minutes=CORRELATION_CONFIG["window_minutes"])
        updated = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ?
            """,
            (event_id,),
        ).fetchone()
        ent_rows = conn.execute(
            """
            SELECT en.type, en.value FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            WHERE ee.event_id = ?
            ORDER BY en.type, en.value
            """,
            (event_id,),
        ).fetchall()
        entities = [{"type": r["type"], "value": r["value"]} for r in ent_rows]
        event_obj = serialize_event_row(updated, entities)

    return {"event": event_obj, "link_count": link_count}


@app.get("/report")
def export_report(
    format: str = Query("html", pattern="^(html|pdf)$"),
    tz: str = Query("Asia/Kolkata"),
) -> Response:
    events = _query_events()
    with get_conn() as conn:
        sources = [dict(r) for r in conn.execute("SELECT * FROM sources ORDER BY id ASC").fetchall()]
        anomalies = detect_anomalies(conn)

    if format == "pdf":
        pdf_bytes = build_pdf_report(events, sources, anomalies, display_tz=tz)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="sync-and-solve-report.pdf"'},
        )

    html_doc = build_html_report(events, sources, anomalies, display_tz=tz)
    return HTMLResponse(
        content=html_doc,
        headers={"Content-Disposition": 'inline; filename="sync-and-solve-report.html"'},
    )
