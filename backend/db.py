"""SQLite schema, case management, migration, and helpers for Sync&Solve."""

from __future__ import annotations

import json
import os
import sqlite3
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Generator, Optional

DB_PATH = Path(os.environ.get("TIMELINE_DB_PATH", Path(__file__).parent / "timeline.db"))
PURGE_AFTER_SECONDS = 10.0

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_opened_at TEXT NOT NULL,
    last_page TEXT NOT NULL DEFAULT 'summary',
    status TEXT NOT NULL DEFAULT 'empty',
    display_tz TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    filters_json TEXT NOT NULL DEFAULT '{}',
    report_exported_at TEXT,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    default_tz TEXT NOT NULL DEFAULT 'UTC',
    clock_offset_seconds REAL NOT NULL DEFAULT 0.0,
    UNIQUE(case_id, name),
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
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
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
    FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    UNIQUE(case_id, type, value),
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS event_entities (
    case_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    entity_id INTEGER NOT NULL,
    PRIMARY KEY (event_id, entity_id),
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    event_a INTEGER NOT NULL,
    event_b INTEGER NOT NULL,
    reason TEXT NOT NULL,
    strength REAL NOT NULL,
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
    FOREIGN KEY (event_a) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (event_b) REFERENCES events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cases_last_opened ON cases(last_opened_at);
CREATE INDEX IF NOT EXISTS idx_sources_case_id ON sources(case_id);
CREATE INDEX IF NOT EXISTS idx_events_case_id ON events(case_id);
CREATE INDEX IF NOT EXISTS idx_events_source_id ON events(source_id);
CREATE INDEX IF NOT EXISTS idx_events_ts_adjusted ON events(ts_utc_adjusted);
CREATE INDEX IF NOT EXISTS idx_entities_case_type_val ON entities(case_id, type, value);
CREATE INDEX IF NOT EXISTS idx_event_entities_case_id ON event_entities(case_id);
CREATE INDEX IF NOT EXISTS idx_links_case_id ON links(case_id);
CREATE INDEX IF NOT EXISTS idx_links_event_a ON links(event_a);
CREATE INDEX IF NOT EXISTS idx_links_event_b ON links(event_b);
"""


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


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


def _table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
        (table_name,),
    ).fetchone()
    return row is not None


def _table_has_column(conn: sqlite3.Connection, table_name: str, column_name: str) -> bool:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return any(r["name"] == column_name for r in rows)


def _migrate_legacy_tables_to_cases(conn: sqlite3.Connection) -> None:
    """
    If an existing pre-cases database is found (sources/events without case_id),
    migrate all existing records safely into one case named 'Demo case'.
    """
    if not _table_exists(conn, "sources"):
        return
    if _table_has_column(conn, "sources", "case_id"):
        return

    ts = now_utc_iso()
    conn.execute("PRAGMA foreign_keys = OFF;")

    # Ensure cases table exists
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS cases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            last_opened_at TEXT NOT NULL,
            last_page TEXT NOT NULL DEFAULT 'summary',
            status TEXT NOT NULL DEFAULT 'empty',
            display_tz TEXT NOT NULL DEFAULT 'Asia/Kolkata',
            filters_json TEXT NOT NULL DEFAULT '{}',
            report_exported_at TEXT,
            deleted_at TEXT
        );
        """
    )

    event_count = 0
    if _table_exists(conn, "events"):
        event_count = int(conn.execute("SELECT COUNT(*) FROM events").fetchone()[0])

    cur = conn.execute(
        """
        INSERT INTO cases (name, created_at, last_opened_at, last_page, status, display_tz, filters_json)
        VALUES (?, ?, ?, 'summary', ?, 'Asia/Kolkata', '{}')
        """,
        ("Demo case", ts, ts, "in_review" if event_count > 0 else "empty"),
    )
    demo_case_id = int(cur.lastrowid)

    # Rename legacy tables aside
    for tbl in ("links", "event_entities", "entities", "events", "sources"):
        if _table_exists(conn, tbl):
            conn.execute(f"ALTER TABLE {tbl} RENAME TO _legacy_{tbl};")

    # Recreate fresh schema with case_id FKs
    conn.executescript(SCHEMA_SQL)

    # Copy existing rows preserving IDs under demo_case_id
    if _table_exists(conn, "_legacy_sources"):
        conn.execute(
            """
            INSERT INTO sources (id, case_id, name, type, default_tz, clock_offset_seconds)
            SELECT id, ?, name, type, default_tz, clock_offset_seconds FROM _legacy_sources;
            """,
            (demo_case_id,),
        )
    if _table_exists(conn, "_legacy_events"):
        conn.execute(
            """
            INSERT INTO events (
                id, case_id, source_id, source_file, source_row, raw_timestamp,
                ts_utc_original, ts_utc_adjusted, confidence, flag,
                interpretation, alternatives_json, description, raw_record_json
            )
            SELECT
                id, ?, source_id, source_file, source_row, raw_timestamp,
                ts_utc_original, ts_utc_adjusted, confidence, flag,
                interpretation, alternatives_json, description, raw_record_json
            FROM _legacy_events;
            """,
            (demo_case_id,),
        )
    if _table_exists(conn, "_legacy_entities"):
        conn.execute(
            """
            INSERT INTO entities (id, case_id, type, value)
            SELECT id, ?, type, value FROM _legacy_entities;
            """,
            (demo_case_id,),
        )
    if _table_exists(conn, "_legacy_event_entities"):
        conn.execute(
            """
            INSERT INTO event_entities (case_id, event_id, entity_id)
            SELECT ?, event_id, entity_id FROM _legacy_event_entities;
            """,
            (demo_case_id,),
        )
    if _table_exists(conn, "_legacy_links"):
        conn.execute(
            """
            INSERT INTO links (id, case_id, event_a, event_b, reason, strength)
            SELECT id, ?, event_a, event_b, reason, strength FROM _legacy_links;
            """,
            (demo_case_id,),
        )

    for tbl in ("links", "event_entities", "entities", "events", "sources"):
        conn.execute(f"DROP TABLE IF EXISTS _legacy_{tbl};")

    # If the legacy DB was completely empty, drop the empty migrated case so welcome screen works cleanly
    if event_count == 0:
        src_count = int(conn.execute("SELECT COUNT(*) FROM sources WHERE case_id = ?", (demo_case_id,)).fetchone()[0])
        if src_count == 0:
            conn.execute("DELETE FROM cases WHERE id = ?", (demo_case_id,))

    conn.execute("PRAGMA foreign_keys = ON;")


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with get_conn() as conn:
        _migrate_legacy_tables_to_cases(conn)
        conn.executescript(SCHEMA_SQL)
        # Ensure filters_json exists if migrating an intermediate schema
        if not _table_has_column(conn, "cases", "filters_json"):
            conn.execute("ALTER TABLE cases ADD COLUMN filters_json TEXT NOT NULL DEFAULT '{}';")
        if not _table_has_column(conn, "cases", "display_tz"):
            conn.execute("ALTER TABLE cases ADD COLUMN display_tz TEXT NOT NULL DEFAULT 'Asia/Kolkata';")
        if not _table_has_column(conn, "cases", "report_exported_at"):
            conn.execute("ALTER TABLE cases ADD COLUMN report_exported_at TEXT;")
        if not _table_has_column(conn, "cases", "deleted_at"):
            conn.execute("ALTER TABLE cases ADD COLUMN deleted_at TEXT;")


def reset_case_data(conn: sqlite3.Connection, case_id: int) -> None:
    """Clear all ingested logs, entities, and links for a single case."""
    conn.execute("DELETE FROM links WHERE case_id = ?", (case_id,))
    conn.execute("DELETE FROM event_entities WHERE case_id = ?", (case_id,))
    conn.execute("DELETE FROM entities WHERE case_id = ?", (case_id,))
    conn.execute("DELETE FROM events WHERE case_id = ?", (case_id,))
    conn.execute("DELETE FROM sources WHERE case_id = ?", (case_id,))
    conn.execute(
        "UPDATE cases SET status = 'empty', report_exported_at = NULL WHERE id = ?",
        (case_id,),
    )


def reset_db() -> None:
    with get_conn() as conn:
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("DELETE FROM links;")
        conn.execute("DELETE FROM event_entities;")
        conn.execute("DELETE FROM entities;")
        conn.execute("DELETE FROM events;")
        conn.execute("DELETE FROM sources;")
        conn.execute("DELETE FROM cases;")
        if _table_exists(conn, "sqlite_sequence"):
            conn.execute("DELETE FROM sqlite_sequence;")
        conn.execute("PRAGMA foreign_keys = ON;")


def purge_expired_deleted_cases(conn: sqlite3.Connection, grace_seconds: float = PURGE_AFTER_SECONDS) -> int:
    """Permanently purge cases whose soft-delete timestamp is older than grace_seconds."""
    rows = conn.execute("SELECT id, deleted_at FROM cases WHERE deleted_at IS NOT NULL").fetchall()
    if not rows:
        return 0
    now_dt = datetime.now(timezone.utc)
    purged = 0
    for row in rows:
        try:
            del_dt = datetime.fromisoformat(row["deleted_at"])
            if del_dt.tzinfo is None:
                del_dt = del_dt.replace(tzinfo=timezone.utc)
            if (now_dt - del_dt).total_seconds() >= grace_seconds:
                conn.execute("DELETE FROM cases WHERE id = ?", (row["id"],))
                purged += 1
        except ValueError:
            continue
    return purged


def derive_case_status(event_count: int, report_exported_at: Optional[str]) -> str:
    if event_count <= 0:
        return "empty"
    if report_exported_at:
        return "report_ready"
    return "in_review"


def sync_case_status(conn: sqlite3.Connection, case_id: int) -> str:
    row = conn.execute("SELECT report_exported_at FROM cases WHERE id = ?", (case_id,)).fetchone()
    if not row:
        return "empty"
    event_count = int(conn.execute("SELECT COUNT(*) FROM events WHERE case_id = ?", (case_id,)).fetchone()[0])
    status = derive_case_status(event_count, row["report_exported_at"])
    conn.execute("UPDATE cases SET status = ? WHERE id = ?", (status, case_id))
    return status


def serialize_case(row: sqlite3.Row, event_count: int = 0, source_count: int = 0) -> dict[str, Any]:
    try:
        filters = json.loads(row["filters_json"] or "{}")
    except json.JSONDecodeError:
        filters = {}
    status = derive_case_status(event_count, row["report_exported_at"])
    return {
        "id": int(row["id"]),
        "name": row["name"],
        "created_at": row["created_at"],
        "last_opened_at": row["last_opened_at"],
        "last_page": row["last_page"] or "summary",
        "status": status,
        "display_tz": row["display_tz"] or "Asia/Kolkata",
        "filters": filters,
        "report_exported_at": row["report_exported_at"],
        "event_count": int(event_count),
        "source_count": int(source_count),
    }


def create_case(conn: sqlite3.Connection, name: str = "Untitled case", display_tz: str = "Asia/Kolkata") -> dict[str, Any]:
    clean_name = (name or "").strip() or "Untitled case"
    ts = now_utc_iso()
    cur = conn.execute(
        """
        INSERT INTO cases (name, created_at, last_opened_at, last_page, status, display_tz, filters_json)
        VALUES (?, ?, ?, 'summary', 'empty', ?, '{}')
        """,
        (clean_name, ts, ts, display_tz or "Asia/Kolkata"),
    )
    row = conn.execute("SELECT * FROM cases WHERE id = ?", (cur.lastrowid,)).fetchone()
    return serialize_case(row, event_count=0, source_count=0)


def get_case_row(conn: sqlite3.Connection, case_id: int, include_deleted: bool = False) -> Optional[sqlite3.Row]:
    if include_deleted:
        return conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone()
    return conn.execute("SELECT * FROM cases WHERE id = ? AND deleted_at IS NULL", (case_id,)).fetchone()


def duplicate_case(conn: sqlite3.Connection, source_case_id: int) -> Optional[dict[str, Any]]:
    orig = get_case_row(conn, source_case_id)
    if not orig:
        return None
    ts = now_utc_iso()
    new_name = f"{orig['name']} (copy)"
    cur = conn.execute(
        """
        INSERT INTO cases (name, created_at, last_opened_at, last_page, status, display_tz, filters_json, report_exported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
        """,
        (
            new_name,
            ts,
            ts,
            orig["last_page"],
            "empty",
            orig["display_tz"],
            orig["filters_json"],
        ),
    )
    new_case_id = int(cur.lastrowid)

    # Copy sources
    src_map: dict[int, int] = {}
    src_rows = conn.execute("SELECT * FROM sources WHERE case_id = ? ORDER BY id ASC", (source_case_id,)).fetchall()
    for sr in src_rows:
        c = conn.execute(
            "INSERT INTO sources (case_id, name, type, default_tz, clock_offset_seconds) VALUES (?, ?, ?, ?, ?)",
            (new_case_id, sr["name"], sr["type"], sr["default_tz"], sr["clock_offset_seconds"]),
        )
        src_map[int(sr["id"])] = int(c.lastrowid)

    # Copy events
    ev_map: dict[int, int] = {}
    ev_rows = conn.execute("SELECT * FROM events WHERE case_id = ? ORDER BY id ASC", (source_case_id,)).fetchall()
    for er in ev_rows:
        c = conn.execute(
            """
            INSERT INTO events (
                case_id, source_id, source_file, source_row, raw_timestamp,
                ts_utc_original, ts_utc_adjusted, confidence, flag,
                interpretation, alternatives_json, description, raw_record_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                new_case_id,
                src_map[int(er["source_id"])],
                er["source_file"],
                er["source_row"],
                er["raw_timestamp"],
                er["ts_utc_original"],
                er["ts_utc_adjusted"],
                er["confidence"],
                er["flag"],
                er["interpretation"],
                er["alternatives_json"],
                er["description"],
                er["raw_record_json"],
            ),
        )
        ev_map[int(er["id"])] = int(c.lastrowid)

    # Copy entities
    ent_map: dict[int, int] = {}
    ent_rows = conn.execute("SELECT * FROM entities WHERE case_id = ? ORDER BY id ASC", (source_case_id,)).fetchall()
    for en in ent_rows:
        c = conn.execute(
            "INSERT INTO entities (case_id, type, value) VALUES (?, ?, ?)",
            (new_case_id, en["type"], en["value"]),
        )
        ent_map[int(en["id"])] = int(c.lastrowid)

    # Copy event_entities
    ee_rows = conn.execute("SELECT * FROM event_entities WHERE case_id = ?", (source_case_id,)).fetchall()
    for ee in ee_rows:
        ne = ev_map.get(int(ee["event_id"]))
        nen = ent_map.get(int(ee["entity_id"]))
        if ne and nen:
            conn.execute(
                "INSERT OR IGNORE INTO event_entities (case_id, event_id, entity_id) VALUES (?, ?, ?)",
                (new_case_id, ne, nen),
            )

    # Copy links
    link_rows = conn.execute("SELECT * FROM links WHERE case_id = ?", (source_case_id,)).fetchall()
    for lr in link_rows:
        na = ev_map.get(int(lr["event_a"]))
        nb = ev_map.get(int(lr["event_b"]))
        if na and nb:
            conn.execute(
                "INSERT INTO links (case_id, event_a, event_b, reason, strength) VALUES (?, ?, ?, ?, ?)",
                (new_case_id, na, nb, lr["reason"], lr["strength"]),
            )

    sync_case_status(conn, new_case_id)
    new_row = conn.execute("SELECT * FROM cases WHERE id = ?", (new_case_id,)).fetchone()
    return serialize_case(new_row, event_count=len(ev_map), source_count=len(src_map))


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
    case_id: int,
    name: str,
    source_type: str,
    default_tz: str,
    clock_offset_seconds: float = 0.0,
) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM sources WHERE case_id = ? AND name = ?",
        (case_id, name),
    ).fetchone()
    if row:
        conn.execute(
            "UPDATE sources SET type = ?, default_tz = ? WHERE id = ? AND case_id = ?",
            (source_type, default_tz, row["id"], case_id),
        )
        updated = conn.execute("SELECT * FROM sources WHERE id = ?", (row["id"],)).fetchone()
        return dict(updated)
    cur = conn.execute(
        "INSERT INTO sources (case_id, name, type, default_tz, clock_offset_seconds) VALUES (?, ?, ?, ?, ?)",
        (case_id, name, source_type, default_tz, float(clock_offset_seconds)),
    )
    created = conn.execute("SELECT * FROM sources WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(created)


def get_or_create_entity(conn: sqlite3.Connection, case_id: int, entity_type: str, value: str) -> int:
    norm_val = value.strip()
    row = conn.execute(
        "SELECT id FROM entities WHERE case_id = ? AND type = ? AND value = ?",
        (case_id, entity_type, norm_val),
    ).fetchone()
    if row:
        return int(row["id"])
    cur = conn.execute(
        "INSERT INTO entities (case_id, type, value) VALUES (?, ?, ?)",
        (case_id, entity_type, norm_val),
    )
    return int(cur.lastrowid)


def serialize_event_row(row: sqlite3.Row, entities: Optional[list[dict[str, str]]] = None) -> dict[str, Any]:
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
        "case_id": row["case_id"] if "case_id" in row.keys() else None,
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


def recompute_source_adjusted_timestamps(
    conn: sqlite3.Connection,
    case_id: int,
    source_id: int,
    offset_seconds: float,
) -> int:
    """Update clock_offset_seconds and recompute ts_utc_adjusted for a source inside one case."""
    conn.execute(
        "UPDATE sources SET clock_offset_seconds = ? WHERE id = ? AND case_id = ?",
        (float(offset_seconds), source_id, case_id),
    )
    rows = conn.execute(
        "SELECT id, ts_utc_original FROM events WHERE case_id = ? AND source_id = ?",
        (case_id, source_id),
    ).fetchall()
    for row in rows:
        adjusted = apply_offset_to_iso(row["ts_utc_original"], offset_seconds)
        conn.execute(
            "UPDATE events SET ts_utc_adjusted = ? WHERE id = ? AND case_id = ?",
            (adjusted, row["id"], case_id),
        )
    return len(rows)


def fetch_existing_context_dates(conn: sqlite3.Connection, case_id: int) -> tuple[list[Any], Optional[int]]:
    """Collect high-confidence dates already in the given case for disambiguation."""
    rows = conn.execute(
        """
        SELECT ts_utc_original FROM events
        WHERE case_id = ?
          AND ts_utc_original IS NOT NULL
          AND confidence >= 0.70
          AND flag NOT IN ('AMBIGUOUS_DATE', 'ASSUMED_YEAR', 'INVALID_TIMESTAMP')
        """,
        (case_id,),
    ).fetchall()
    dates = []
    for row in rows:
        try:
            dates.append(datetime.fromisoformat(row["ts_utc_original"]).date())
        except ValueError:
            continue
    ref_year = Counter(d.year for d in dates).most_common(1)[0][0] if dates else None
    return dates, ref_year
