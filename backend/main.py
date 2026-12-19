"""FastAPI backend for Sync&Solve with multi-case management."""

from __future__ import annotations

import json
import os
from collections import defaultdict
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel

from correlator import detect_anomalies, is_continuous_source, rebuild_links, suggest_offset_for_source
from db import (
    apply_offset_to_iso,
    create_case,
    duplicate_case,
    fetch_existing_context_dates,
    get_case_row,
    get_conn,
    get_or_create_entity,
    get_or_create_source,
    init_db,
    now_utc_iso,
    purge_expired_deleted_cases,
    recompute_source_adjusted_timestamps,
    reset_case_data,
    serialize_case,
    serialize_event_row,
    sync_case_status,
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

CORRELATION_CONFIG = {"window_minutes": 5.0}

app = FastAPI(
    title="Sync&Solve API",
    version="2.0.0",
    description="Sync the clocks. Solve the case. Multi-case forensic timeline workspace.",
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

# Add the deployed Vercel URL to ALLOWED_ORIGINS in Render's environment.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateCasePayload(BaseModel):
    name: str = "Untitled case"
    display_tz: str = "Asia/Kolkata"


class UpdateCasePayload(BaseModel):
    name: Optional[str] = None
    last_page: Optional[str] = None
    display_tz: Optional[str] = None
    filters: Optional[dict[str, Any]] = None
    touch_opened: Optional[bool] = False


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
    with get_conn() as conn:
        if conn.execute("SELECT 1 FROM cases LIMIT 1").fetchone():
            return
        demo_case = create_case(conn, name="Demo case")
    load_demo_data_for_case(demo_case["id"])


def _require_case(conn, case_id: int):
    purge_expired_deleted_cases(conn)
    row = get_case_row(conn, case_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found.")
    return row


def _fetch_entity_map(conn, case_id: int) -> dict[int, list[dict[str, str]]]:
    rows = conn.execute(
        """
        SELECT ee.event_id, en.type, en.value
        FROM event_entities ee
        JOIN entities en ON en.id = ee.entity_id
        WHERE ee.case_id = ?
        ORDER BY en.type, en.value
        """,
        (case_id,),
    ).fetchall()
    ent_map: dict[int, list[dict[str, str]]] = defaultdict(list)
    for r in rows:
        ent_map[int(r["event_id"])].append({"type": r["type"], "value": r["value"]})
    return ent_map


def _ingest_records(
    case_id: int,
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
        stripped = content.lstrip()
        if stripped.startswith((b"[", b"{")):
            records = parse_json_bytes(content, source_type=source_type)
        else:
            records = parse_csv_bytes(content, source_type=source_type)

    if not records:
        raise HTTPException(status_code=400, detail=f"No valid records found in {filename}.")

    with get_conn() as conn:
        _require_case(conn, case_id)
        source = get_or_create_source(conn, case_id, source_name, source_type, default_tz)
        src_id = int(source["id"])
        offset_sec = float(source["clock_offset_seconds"])

        db_dates, db_ref_year = fetch_existing_context_dates(conn, case_id)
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
                    case_id, source_id, source_file, source_row, raw_timestamp,
                    ts_utc_original, ts_utc_adjusted, confidence, flag,
                    interpretation, alternatives_json, description, raw_record_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    case_id,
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
                ent_id = get_or_create_entity(conn, case_id, etype, eval_)
                conn.execute(
                    "INSERT OR IGNORE INTO event_entities (case_id, event_id, entity_id) VALUES (?, ?, ?)",
                    (case_id, ev_id, ent_id),
                )

        link_count = rebuild_links(conn, case_id=case_id, window_minutes=CORRELATION_CONFIG["window_minutes"])
        new_status = sync_case_status(conn, case_id)

    return {
        "source": source,
        "source_file": filename,
        "ingested_count": len(inserted_ids),
        "flagged_count": flagged_count,
        "link_count": link_count,
        "status": new_status,
    }


def _query_events(
    case_id: int,
    source: Optional[str] = None,
    entity: Optional[str] = None,
    ts_from: Optional[str] = None,
    ts_to: Optional[str] = None,
    min_confidence: Optional[float] = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = ["e.case_id = ?"]
    params: list[Any] = [case_id]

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
                    WHERE ee2.case_id = e.case_id
                      AND ee2.event_id = e.id
                      AND LOWER(en2.type) = LOWER(?)
                      AND LOWER(en2.value) LIKE LOWER(?)
                )"""
            )
            params.extend([e_type.strip(), f"%{e_val.strip()}%"])
        else:
            clauses.append(
                """EXISTS (
                    SELECT 1 FROM event_entities ee2
                    JOIN entities en2 ON en2.id = ee2.entity_id
                    WHERE ee2.case_id = e.case_id
                      AND ee2.event_id = e.id
                      AND LOWER(en2.value) LIKE LOWER(?)
                )"""
            )
            params.append(f"%{ent_filter}%")

    where_sql = f"WHERE {' AND '.join(clauses)}"
    sql = f"""
        SELECT e.*, s.name AS source_name, s.type AS source_type,
               s.default_tz AS source_default_tz, s.clock_offset_seconds
        FROM events e
        JOIN sources s ON s.id = e.source_id
        {where_sql}
        ORDER BY COALESCE(e.ts_utc_adjusted, '9999-12-31T23:59:59+00:00') ASC, e.id ASC
    """

    with get_conn() as conn:
        _require_case(conn, case_id)
        rows = conn.execute(sql, params).fetchall()
        ent_map = _fetch_entity_map(conn, case_id)
        return [serialize_event_row(r, ent_map.get(int(r["id"]), [])) for r in rows]


def _serialize_case_with_counts(conn, case_id: int) -> dict[str, Any]:
    row = get_case_row(conn, case_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Case {case_id} not found.")
    ev_count = int(conn.execute("SELECT COUNT(*) FROM events WHERE case_id = ?", (case_id,)).fetchone()[0])
    src_count = int(conn.execute("SELECT COUNT(*) FROM sources WHERE case_id = ?", (case_id,)).fetchone()[0])
    return serialize_case(row, event_count=ev_count, source_count=src_count)


# ---------------------------------------------------------------------------
# Health & Case Management Endpoints
# ---------------------------------------------------------------------------

@app.get("/")
def root() -> dict[str, str]:
    return {"app": "Sync&Solve API", "status": "ok"}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/cases")
def list_cases() -> list[dict[str, Any]]:
    with get_conn() as conn:
        purge_expired_deleted_cases(conn)
        rows = conn.execute(
            """
            SELECT c.*,
                   (SELECT COUNT(*) FROM events e WHERE e.case_id = c.id) AS event_count,
                   (SELECT COUNT(*) FROM sources s WHERE s.case_id = c.id) AS source_count
            FROM cases c
            WHERE c.deleted_at IS NULL
            ORDER BY c.last_opened_at DESC, c.id DESC
            """
        ).fetchall()
        return [
            serialize_case(r, event_count=r["event_count"], source_count=r["source_count"])
            for r in rows
        ]


@app.post("/cases")
def api_create_case(payload: CreateCasePayload) -> dict[str, Any]:
    with get_conn() as conn:
        purge_expired_deleted_cases(conn)
        return create_case(conn, name=payload.name, display_tz=payload.display_tz)


@app.get("/cases/{case_id}")
def api_get_case(case_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        conn.execute("UPDATE cases SET last_opened_at = ? WHERE id = ?", (now_utc_iso(), case_id))
        return _serialize_case_with_counts(conn, case_id)


@app.patch("/cases/{case_id}")
def api_update_case(case_id: int, payload: UpdateCasePayload) -> dict[str, Any]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        updates = []
        params: list[Any] = []
        if payload.name is not None:
            clean = payload.name.strip()
            if clean:
                updates.append("name = ?")
                params.append(clean)
        if payload.last_page is not None:
            allowed_pages = {"summary", "evidence", "fix-times", "timeline", "connections", "red-flags", "report"}
            if payload.last_page in allowed_pages:
                updates.append("last_page = ?")
                params.append(payload.last_page)
        if payload.display_tz is not None and payload.display_tz.strip():
            updates.append("display_tz = ?")
            params.append(payload.display_tz.strip())
        if payload.filters is not None:
            updates.append("filters_json = ?")
            params.append(json.dumps(payload.filters))
        if payload.touch_opened:
            updates.append("last_opened_at = ?")
            params.append(now_utc_iso())

        if updates:
            params.append(case_id)
            conn.execute(f"UPDATE cases SET {', '.join(updates)} WHERE id = ?", params)

        return _serialize_case_with_counts(conn, case_id)


@app.post("/cases/{case_id}/duplicate")
def api_duplicate_case(case_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        purge_expired_deleted_cases(conn)
        dup = duplicate_case(conn, case_id)
        if not dup:
            raise HTTPException(status_code=404, detail=f"Case {case_id} not found.")
        return dup


@app.delete("/cases/{case_id}")
def api_soft_delete_case(case_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        purge_expired_deleted_cases(conn)
        row = get_case_row(conn, case_id)
        if not row:
            raise HTTPException(status_code=404, detail=f"Case {case_id} not found.")
        ts = now_utc_iso()
        conn.execute("UPDATE cases SET deleted_at = ? WHERE id = ?", (ts, case_id))
    return {"status": "deleted", "case_id": case_id, "deleted_at": ts, "undo_seconds": 10}


@app.post("/cases/{case_id}/restore")
def api_restore_case(case_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        row = get_case_row(conn, case_id, include_deleted=True)
        if not row:
            raise HTTPException(status_code=404, detail="This case has already been permanently removed.")
        conn.execute("UPDATE cases SET deleted_at = NULL, last_opened_at = ? WHERE id = ?", (now_utc_iso(), case_id))
        return _serialize_case_with_counts(conn, case_id)


# ---------------------------------------------------------------------------
# Case-Scoped Forensic Endpoints (/cases/{case_id}/...)
# ---------------------------------------------------------------------------

@app.post("/cases/{case_id}/upload")
async def upload_log(
    case_id: int,
    file: UploadFile = File(...),
    source_type: str = Form("generic"),
    default_timezone: str = Form("UTC"),
    source_name: Optional[str] = Form(None),
) -> dict[str, Any]:
    content = await file.read()
    filename = file.filename or "uploaded_log"
    derived_name = (source_name or Path(filename).stem).strip() or "uploaded_source"
    return _ingest_records(case_id, filename, content, derived_name, source_type.strip(), default_timezone.strip())


@app.post("/cases/{case_id}/demo/load")
def load_demo_data_for_case(case_id: int) -> dict[str, Any]:
    """Reset this case's data and load all 5 fictional incident log files into it."""
    if not SAMPLE_DATA_DIR.exists():
        raise HTTPException(status_code=500, detail="sample_data directory not found.")

    with get_conn() as conn:
        _require_case(conn, case_id)
        reset_case_data(conn, case_id)

    results = []
    for item in DEMO_SOURCES:
        fpath = SAMPLE_DATA_DIR / item["filename"]
        if not fpath.exists():
            continue
        res = _ingest_records(
            case_id=case_id,
            filename=item["filename"],
            content=fpath.read_bytes(),
            source_name=item["name"],
            source_type=item["type"],
            default_tz=item["default_tz"],
        )
        results.append(res)

    with get_conn() as conn:
        total_events = int(conn.execute("SELECT COUNT(*) FROM events WHERE case_id = ?", (case_id,)).fetchone()[0])
        total_links = int(conn.execute("SELECT COUNT(*) FROM links WHERE case_id = ?", (case_id,)).fetchone()[0])
        anomalies = detect_anomalies(conn, case_id=case_id)
        sync_case_status(conn, case_id)

    return {
        "status": "loaded",
        "case_id": case_id,
        "sources_loaded": len(results),
        "total_events": total_events,
        "total_links": total_links,
        "anomaly_count": len(anomalies),
        "details": results,
    }


@app.delete("/cases/{case_id}/reset")
def reset_single_case(case_id: int) -> dict[str, str]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        reset_case_data(conn, case_id)
    return {"status": "cleared"}


@app.get("/cases/{case_id}/sources")
def list_sources(case_id: int) -> list[dict[str, Any]]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        rows = conn.execute(
            """
            SELECT s.*, COUNT(e.id) AS event_count
            FROM sources s
            LEFT JOIN events e ON e.source_id = s.id AND e.case_id = s.case_id
            WHERE s.case_id = ?
            GROUP BY s.id
            ORDER BY s.id ASC
            """,
            (case_id,),
        ).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            item["continuous"] = is_continuous_source(item["name"], item["type"])
            result.append(item)
        return result


@app.post("/cases/{case_id}/sources/{source_id}/offset")
def set_source_offset(case_id: int, source_id: int, payload: OffsetPayload) -> dict[str, Any]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        src = conn.execute("SELECT * FROM sources WHERE id = ? AND case_id = ?", (source_id, case_id)).fetchone()
        if not src:
            raise HTTPException(status_code=404, detail=f"Source {source_id} not found in case {case_id}.")

        updated_events = recompute_source_adjusted_timestamps(conn, case_id, source_id, payload.clock_offset_seconds)
        window = payload.window_minutes if payload.window_minutes is not None else CORRELATION_CONFIG["window_minutes"]
        link_count = rebuild_links(conn, case_id=case_id, window_minutes=float(window))
        anomalies = detect_anomalies(conn, case_id=case_id)
        updated_src = dict(conn.execute("SELECT * FROM sources WHERE id = ? AND case_id = ?", (source_id, case_id)).fetchone())

    return {
        "source": updated_src,
        "updated_events": updated_events,
        "link_count": link_count,
        "anomaly_count": len(anomalies),
    }


@app.get("/cases/{case_id}/sources/{source_id}/suggest-offset")
def get_suggested_offset(case_id: int, source_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        try:
            return suggest_offset_for_source(conn, case_id=case_id, source_id=source_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc))


@app.post("/cases/{case_id}/correlate")
def trigger_recorrelate(case_id: int, payload: CorrelatePayload) -> dict[str, Any]:
    window = max(1.0, float(payload.window_minutes))
    with get_conn() as conn:
        _require_case(conn, case_id)
        link_count = rebuild_links(conn, case_id=case_id, window_minutes=window)
    return {"window_minutes": window, "link_count": link_count}


@app.get("/cases/{case_id}/entities")
def list_entities(case_id: int) -> list[dict[str, Any]]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        rows = conn.execute(
            """
            SELECT en.id, en.type, en.value, COUNT(ee.event_id) AS event_count
            FROM entities en
            LEFT JOIN event_entities ee ON ee.entity_id = en.id AND ee.case_id = en.case_id
            WHERE en.case_id = ?
            GROUP BY en.id
            ORDER BY event_count DESC, en.type ASC, en.value ASC
            """,
            (case_id,),
        ).fetchall()
        return [dict(r) for r in rows]


@app.get("/cases/{case_id}/events")
def get_events(
    case_id: int,
    source: Optional[str] = Query(None),
    entity: Optional[str] = Query(None),
    from_ts: Optional[str] = Query(None, alias="from"),
    to_ts: Optional[str] = Query(None, alias="to"),
    min_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
) -> list[dict[str, Any]]:
    return _query_events(
        case_id=case_id,
        source=source,
        entity=entity,
        ts_from=from_ts,
        ts_to=to_ts,
        min_confidence=min_confidence,
    )


@app.get("/cases/{case_id}/events/{event_id}")
def get_event_detail(case_id: int, event_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        row = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ? AND e.case_id = ?
            """,
            (event_id, case_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Event {event_id} not found in case {case_id}.")
        ent_rows = conn.execute(
            """
            SELECT en.type, en.value FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            WHERE ee.event_id = ? AND ee.case_id = ?
            ORDER BY en.type, en.value
            """,
            (event_id, case_id),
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
            WHERE l.case_id = ? AND (l.event_a = ? OR l.event_b = ?)
            ORDER BY l.strength DESC
            """,
            (case_id, event_id, event_id),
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


@app.post("/cases/{case_id}/events/{event_id}/resolve-date")
def resolve_ambiguous_date(case_id: int, event_id: int, payload: ResolveDatePayload) -> dict[str, Any]:
    """Save the reviewer's chosen candidate UTC date for an ambiguous event inside a case."""
    with get_conn() as conn:
        _require_case(conn, case_id)
        row = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ? AND e.case_id = ?
            """,
            (event_id, case_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Event {event_id} not found in case {case_id}.")

        chosen_label = (payload.label or payload.ts_utc).strip()
        ts_orig = payload.ts_utc.strip()
        ts_adj = apply_offset_to_iso(ts_orig, float(row["clock_offset_seconds"]))
        note = f"Chosen by reviewer as {chosen_label} (previously could mean two dates)."

        conn.execute(
            """
            UPDATE events
            SET ts_utc_original = ?,
                ts_utc_adjusted = ?,
                confidence = 0.85,
                flag = 'RESOLVED_BY_USER',
                interpretation = ?
            WHERE id = ? AND case_id = ?
            """,
            (ts_orig, ts_adj, note, event_id, case_id),
        )
        link_count = rebuild_links(conn, case_id=case_id, window_minutes=CORRELATION_CONFIG["window_minutes"])
        updated = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type,
                   s.default_tz AS source_default_tz, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.id = ? AND e.case_id = ?
            """,
            (event_id, case_id),
        ).fetchone()
        ent_rows = conn.execute(
            """
            SELECT en.type, en.value FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            WHERE ee.event_id = ? AND ee.case_id = ?
            ORDER BY en.type, en.value
            """,
            (event_id, case_id),
        ).fetchall()
        entities = [{"type": r["type"], "value": r["value"]} for r in ent_rows]
        event_obj = serialize_event_row(updated, entities)

    return {"event": event_obj, "link_count": link_count}


@app.get("/cases/{case_id}/graph")
def get_graph(
    case_id: int,
    source: Optional[str] = Query(None),
    entity: Optional[str] = Query(None),
    from_ts: Optional[str] = Query(None, alias="from"),
    to_ts: Optional[str] = Query(None, alias="to"),
    min_confidence: Optional[float] = Query(None, ge=0.0, le=1.0),
) -> dict[str, Any]:
    events = _query_events(
        case_id=case_id,
        source=source,
        entity=entity,
        ts_from=from_ts,
        ts_to=to_ts,
        min_confidence=min_confidence,
    )
    visible_ids = {int(ev["id"]) for ev in events}

    with get_conn() as conn:
        link_rows = conn.execute(
            "SELECT * FROM links WHERE case_id = ? ORDER BY strength DESC, id ASC",
            (case_id,),
        ).fetchall()

    nodes = [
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
        for ev in events
    ]

    edges = [
        {
            "id": f"link-{lr['id']}",
            "source": str(lr["event_a"]),
            "target": str(lr["event_b"]),
            "reason": lr["reason"],
            "strength": float(lr["strength"]),
        }
        for lr in link_rows
        if int(lr["event_a"]) in visible_ids and int(lr["event_b"]) in visible_ids
    ]

    return {
        "nodes": nodes,
        "edges": edges,
        "window_minutes": CORRELATION_CONFIG["window_minutes"],
    }


@app.get("/cases/{case_id}/anomalies")
def get_anomalies(
    case_id: int,
    gap_minutes: float = Query(10.0, ge=1.0, le=120.0),
    conflict_minutes: float = Query(3.0, ge=0.5, le=60.0),
) -> list[dict[str, Any]]:
    with get_conn() as conn:
        _require_case(conn, case_id)
        return detect_anomalies(
            conn,
            case_id=case_id,
            gap_threshold_minutes=gap_minutes,
            conflict_window_minutes=conflict_minutes,
        )


@app.get("/cases/{case_id}/report")
def export_report(
    case_id: int,
    format: str = Query("html", pattern="^(html|pdf)$"),
    tz: str = Query("Asia/Kolkata"),
) -> Response:
    events = _query_events(case_id=case_id)
    with get_conn() as conn:
        _require_case(conn, case_id)
        # Mark report exported so case status becomes report_ready
        conn.execute(
            "UPDATE cases SET report_exported_at = ?, status = ? WHERE id = ?",
            (now_utc_iso(), "report_ready" if events else "empty", case_id),
        )
        sources = [
            dict(r)
            for r in conn.execute("SELECT * FROM sources WHERE case_id = ? ORDER BY id ASC", (case_id,)).fetchall()
        ]
        anomalies = detect_anomalies(conn, case_id=case_id)

    if format == "pdf":
        pdf_bytes = build_pdf_report(events, sources, anomalies, display_tz=tz)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="sync-and-solve-case-{case_id}.pdf"'},
        )

    html_doc = build_html_report(events, sources, anomalies, display_tz=tz)
    return HTMLResponse(
        content=html_doc,
        headers={"Content-Disposition": f'inline; filename="sync-and-solve-case-{case_id}.html"'},
    )
