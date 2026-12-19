"""SQLite schema and helper utilities for Sync&Solve."""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Generator, Optional

DB_PATH = Path(os.environ.get("TIMELINE_DB_PATH", Path(__file__).parent / "timeline.db"))


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    default_tz TEXT NOT NULL DEFAULT 'UTC',
    clock_offset_seconds REAL NOT NULL DEFAULT 0.0
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id INTEGER NOT NULL,
    source_file TEXT NOT NULL,
    source_row INTEGER NOT NULL,
    raw_timestamp TEXT NOT NULL,
    ts_utc_original TEXT,
    ts_utc_adjusted TEXT,
    confidence REAL NOT NULL DEFAULT 0.0,
    flag TEXT NOT NULL DEFAULT 'OK',
    interpretation TEXT NOT NULL DEFAULT '',
    alternatives_json TEXT NOT NULL DEFAULT '[]',
    description TEXT NOT NULL DEFAULT '',
    raw_record_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    UNIQUE(type, value)
);

CREATE TABLE IF NOT EXISTS event_entities (
    event_id INTEGER NOT NULL,
    entity_id INTEGER NOT NULL,
    PRIMARY KEY (event_id, entity_id),
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_a INTEGER NOT NULL,
    event_b INTEGER NOT NULL,
    reason TEXT NOT NULL,
    strength REAL NOT NULL,
    FOREIGN KEY (event_a) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (event_b) REFERENCES events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_events_source_id ON events(source_id);
CREATE INDEX IF NOT EXISTS idx_events_ts_adjusted ON events(ts_utc_adjusted);
CREATE INDEX IF NOT EXISTS idx_entities_type_value ON entities(type, value);
CREATE INDEX IF NOT EXISTS idx_links_event_a ON links(event_a);
CREATE INDEX IF NOT EXISTS idx_links_event_b ON links(event_b);
"""


@contextmanager
def get_conn() -> Generator[sqlite3.Connection, None, None]:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        conn.executescript(SCHEMA_SQL)


def reset_db() -> None:
    with get_conn() as conn:
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("DELETE FROM links;")
        conn.execute("DELETE FROM event_entities;")
        conn.execute("DELETE FROM entities;")
        conn.execute("DELETE FROM events;")
        conn.execute("DELETE FROM sources;")
        conn.execute("DELETE FROM sqlite_sequence;")
        conn.execute("PRAGMA foreign_keys = ON;")


def apply_offset_to_iso(ts_utc_iso: Optional[str], offset_seconds: float) -> Optional[str]:
    """Shift an ISO-8601 UTC timestamp by offset_seconds."""
    if not ts_utc_iso:
        return None
    try:
        dt = datetime.fromisoformat(ts_utc_iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        adjusted = dt.astimezone(timezone.utc) + timedelta(seconds=float(offset_seconds))
        if adjusted.microsecond:
            return adjusted.isoformat()
        return adjusted.replace(microsecond=0).isoformat()
    except ValueError:
        return ts_utc_iso


def get_or_create_source(
    conn: sqlite3.Connection,
    name: str,
    source_type: str,
    default_tz: str,
    clock_offset_seconds: float = 0.0,
) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM sources WHERE name = ?", (name,)).fetchone()
    if row:
        conn.execute(
            "UPDATE sources SET type = ?, default_tz = ? WHERE id = ?",
            (source_type, default_tz, row["id"]),
        )
        updated = conn.execute("SELECT * FROM sources WHERE id = ?", (row["id"],)).fetchone()
        return dict(updated)
    cur = conn.execute(
        "INSERT INTO sources (name, type, default_tz, clock_offset_seconds) VALUES (?, ?, ?, ?)",
        (name, source_type, default_tz, float(clock_offset_seconds)),
    )
    created = conn.execute("SELECT * FROM sources WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(created)


def get_or_create_entity(conn: sqlite3.Connection, entity_type: str, value: str) -> int:
    norm_val = value.strip()
    row = conn.execute(
        "SELECT id FROM entities WHERE type = ? AND value = ?",
        (entity_type, norm_val),
    ).fetchone()
    if row:
        return int(row["id"])
    cur = conn.execute(
        "INSERT INTO entities (type, value) VALUES (?, ?)",
        (entity_type, norm_val),
    )
    return int(cur.lastrowid)


def serialize_event_row(row: sqlite3.Row, entities: Optional[list[dict[str, str]]] = None) -> dict[str, Any]:
    alternatives: list[Any]
    raw_record: dict[str, Any]
    try:
        alternatives = json.loads(row["alternatives_json"] or "[]")
    except json.JSONDecodeError:
        alternatives = []
    try:
        raw_record = json.loads(row["raw_record_json"] or "{}")
    except json.JSONDecodeError:
        raw_record = {}

    return {
        "id": row["id"],
        "source_id": row["source_id"],
        "source_name": row["source_name"] if "source_name" in row.keys() else None,
        "source_type": row["source_type"] if "source_type" in row.keys() else None,
        "source_default_tz": row["source_default_tz"] if "source_default_tz" in row.keys() else None,
        "clock_offset_seconds": row["clock_offset_seconds"] if "clock_offset_seconds" in row.keys() else 0.0,
        "source_file": row["source_file"],
        "source_row": row["source_row"],
        "raw_timestamp": row["raw_timestamp"],
        "ts_utc_original": row["ts_utc_original"],
        "ts_utc_adjusted": row["ts_utc_adjusted"],
        "confidence": row["confidence"],
        "flag": row["flag"],
        "interpretation": row["interpretation"],
        "alternatives": alternatives,
        "description": row["description"],
        "raw_record": raw_record,
        "entities": entities or [],
    }


def recompute_source_adjusted_timestamps(conn: sqlite3.Connection, source_id: int, offset_seconds: float) -> int:
    """Update clock_offset_seconds and recompute ts_utc_adjusted for all events of a source."""
    conn.execute(
        "UPDATE sources SET clock_offset_seconds = ? WHERE id = ?",
        (float(offset_seconds), source_id),
    )
    rows = conn.execute(
        "SELECT id, ts_utc_original FROM events WHERE source_id = ?",
        (source_id,),
    ).fetchall()
    for row in rows:
        adjusted = apply_offset_to_iso(row["ts_utc_original"], offset_seconds)
        conn.execute(
            "UPDATE events SET ts_utc_adjusted = ? WHERE id = ?",
            (adjusted, row["id"]),
        )
    return len(rows)


def fetch_existing_context_dates(conn: sqlite3.Connection) -> tuple[list[Any], Optional[int]]:
    """Collect high-confidence dates already in the DB for cross-source context disambiguation."""
    from collections import Counter

    rows = conn.execute(
        """
        SELECT ts_utc_original FROM events
        WHERE ts_utc_original IS NOT NULL
          AND confidence >= 0.70
          AND flag NOT IN ('AMBIGUOUS_DATE', 'ASSUMED_YEAR', 'INVALID_TIMESTAMP')
        """
    ).fetchall()
    dates = []
    for row in rows:
        try:
            dates.append(datetime.fromisoformat(row["ts_utc_original"]).date())
        except ValueError:
            continue
    ref_year = Counter(d.year for d in dates).most_common(1)[0][0] if dates else None
    return dates, ref_year
