"""Explainable event correlator, clock-skew offset suggester, and anomaly detector."""

from __future__ import annotations

import sqlite3
import statistics
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Optional

# Entity priority when multiple entities link the same pair of events
ENTITY_PRIORITY = {
    "ip": 1,
    "device": 2,
    "person": 3,
    "location": 4,
}


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(ts)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def _load_events_with_entities(conn: sqlite3.Connection, case_id: Optional[int] = None) -> list[dict[str, Any]]:
    if case_id is not None:
        event_rows = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            WHERE e.case_id = ?
            ORDER BY e.ts_utc_adjusted ASC, e.id ASC
            """,
            (case_id,),
        ).fetchall()
        ent_rows = conn.execute(
            """
            SELECT ee.event_id, en.type, en.value
            FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            WHERE ee.case_id = ?
            """,
            (case_id,),
        ).fetchall()
    else:
        event_rows = conn.execute(
            """
            SELECT e.*, s.name AS source_name, s.type AS source_type, s.clock_offset_seconds
            FROM events e
            JOIN sources s ON s.id = e.source_id
            ORDER BY e.ts_utc_adjusted ASC, e.id ASC
            """
        ).fetchall()
        ent_rows = conn.execute(
            """
            SELECT ee.event_id, en.type, en.value
            FROM event_entities ee
            JOIN entities en ON en.id = ee.entity_id
            """
        ).fetchall()

    ent_map: dict[int, list[tuple[str, str]]] = defaultdict(list)
    for er in ent_rows:
        ent_map[int(er["event_id"])].append((er["type"], er["value"]))

    events: list[dict[str, Any]] = []
    for row in event_rows:
        dt = _parse_iso(row["ts_utc_adjusted"])
        events.append(
            {
                "id": int(row["id"]),
                "source_id": int(row["source_id"]),
                "source_name": row["source_name"],
                "source_type": row["source_type"],
                "ts_utc_adjusted": row["ts_utc_adjusted"],
                "ts_dt": dt,
                "flag": row["flag"],
                "confidence": float(row["confidence"]),
                "description": row["description"],
                "entities": ent_map.get(int(row["id"]), []),
            }
        )
    return events


def rebuild_links(conn: sqlite3.Connection, case_id: int, window_minutes: float = 5.0) -> int:
    """
    Recompute all explainable correlation links for a single case using current
    adjusted timestamps (reflecting any clock skew changes).

    Rules:
      1. Shared entity (strength 0.9): e.g. "same IP 10.0.0.5"
         - Applied across different sources within an active window so the
           graph stays focused and readable.
      2. Same location within 5 minutes across different sources (strength 0.7)
      3. Time proximity within window_minutes across different sources (strength 0.4)
    """
    conn.execute("DELETE FROM links WHERE case_id = ?;", (case_id,))
    events = _load_events_with_entities(conn, case_id=case_id)

    # Filter events that have valid adjusted timestamps
    timed_events = [e for e in events if e["ts_dt"] is not None]
    window_sec = max(60.0, float(window_minutes) * 60.0)
    location_window_sec = 5.0 * 60.0
    # Shared IP/device can bridge slightly wider windows across the incident
    strong_entity_window_sec = max(window_sec * 4.0, 20.0 * 60.0)
    # Time-only proximity uses tighter cap to stay high-signal
    proximity_window_sec = min(window_sec, 120.0) if window_minutes <= 5.0 else window_sec

    best_links: dict[tuple[int, int], tuple[float, int, str]] = {}

    def consider(a_id: int, b_id: int, strength: float, priority: int, reason: str) -> None:
        key = (a_id, b_id) if a_id < b_id else (b_id, a_id)
        existing = best_links.get(key)
        if existing is None or (strength > existing[0]) or (
            strength == existing[0] and priority < existing[1]
        ):
            best_links[key] = (strength, priority, reason)

    n = len(timed_events)
    for i in range(n):
        ea = timed_events[i]
        # Skip wildly offset ambiguous-date events from creating bogus time links
        if ea["flag"] == "AMBIGUOUS_DATE":
            # Still allow strong entity link for ambiguous events against closest IP/device
            pass

        ent_set_a = set(ea["entities"])
        locs_a = {val for et, val in ent_set_a if et == "location"}

        for j in range(i + 1, n):
            eb = timed_events[j]
            diff_sec = abs((eb["ts_dt"] - ea["ts_dt"]).total_seconds())

            # Events are sorted by ts_utc_adjusted; stop scanning far future
            if diff_sec > strong_entity_window_sec and ea["flag"] != "AMBIGUOUS_DATE":
                break

            ent_set_b = set(eb["entities"])
            shared = ent_set_a & ent_set_b
            cross_source = ea["source_id"] != eb["source_id"]

            # Rule 1: Shared entity (strength 0.9)
            if shared:
                # Prioritize IP/device, then person, then location
                sorted_shared = sorted(
                    shared, key=lambda pair: (ENTITY_PRIORITY.get(pair[0], 99), pair[1])
                )
                top_type, top_val = sorted_shared[0]

                if top_type in ("ip", "device") and diff_sec <= strong_entity_window_sec:
                    if cross_source or diff_sec <= window_sec:
                        label = top_type.upper() if top_type == "ip" else top_type
                        consider(
                            ea["id"],
                            eb["id"],
                            0.9,
                            ENTITY_PRIORITY.get(top_type, 99),
                            f"same {label} {top_val}",
                        )
                        continue
                elif top_type == "person" and cross_source and diff_sec <= window_sec:
                    consider(
                        ea["id"],
                        eb["id"],
                        0.9,
                        ENTITY_PRIORITY["person"],
                        f"same person {top_val}",
                    )
                    continue

            # Rule 2: Same location within 5 minutes across different sources (strength 0.7)
            if cross_source and diff_sec <= location_window_sec:
                shared_locs = sorted(locs_a & {val for et, val in ent_set_b if et == "location"})
                if shared_locs:
                    mins = diff_sec / 60.0
                    consider(
                        ea["id"],
                        eb["id"],
                        0.7,
                        10,
                        f"same location {shared_locs[0]} within {mins:.1f}m",
                    )
                    continue

            # Rule 3: Time proximity within N minutes across different sources (strength 0.4)
            if cross_source and diff_sec <= proximity_window_sec:
                if ea["flag"] == "AMBIGUOUS_DATE" or eb["flag"] == "AMBIGUOUS_DATE":
                    continue
                mins = diff_sec / 60.0
                consider(
                    ea["id"],
                    eb["id"],
                    0.4,
                    20,
                    f"time proximity ({mins:.1f}m across {ea['source_name']} & {eb['source_name']})",
                )

    # Prune excessive degree per node so the crime-board graph stays clean and navigable
    max_edges_per_node = 8
    degree: dict[int, int] = defaultdict(int)
    sorted_candidates = sorted(
        best_links.items(),
        key=lambda item: (-item[1][0], item[1][1], item[0][0], item[0][1]),
    )

    inserted = 0
    rows_to_insert = []
    for (a_id, b_id), (strength, _prio, reason) in sorted_candidates:
        if degree[a_id] >= max_edges_per_node and degree[b_id] >= max_edges_per_node:
            continue
        # Always keep strong unique cross-source edges, softly cap noisy 0.4 edges
        if strength < 0.7 and (degree[a_id] >= 4 or degree[b_id] >= 4):
            continue
        degree[a_id] += 1
        degree[b_id] += 1
        rows_to_insert.append((case_id, a_id, b_id, reason, float(strength)))
        inserted += 1

    conn.executemany(
        "INSERT INTO links (case_id, event_a, event_b, reason, strength) VALUES (?, ?, ?, ?, ?)",
        rows_to_insert,
    )
    return inserted


def suggest_offset_for_source(
    conn: sqlite3.Connection,
    case_id: int,
    source_id: int,
    max_pair_diff_seconds: float = 900.0,
) -> dict[str, Any]:
    """
    Find likely-simultaneous event pairs (same person + same location) between
    target source and other sources inside one case, then suggest a median clock offset in seconds.

    Sign convention: ts_utc_adjusted = ts_utc_original + clock_offset_seconds.
    If CCTV runs 3 minutes fast (+180s ahead), suggested_offset_seconds is -180.
    """
    src_row = conn.execute(
        "SELECT * FROM sources WHERE id = ? AND case_id = ?",
        (source_id, case_id),
    ).fetchone()
    if not src_row:
        raise ValueError(f"Source {source_id} not found")

    all_events = _load_events_with_entities(conn, case_id=case_id)
    target_events = [
        e for e in all_events
        if e["source_id"] == source_id and e["ts_dt"] is not None and e["flag"] != "AMBIGUOUS_DATE"
    ]

    # Need original (unadjusted) timestamps for absolute suggested offset
    orig_rows = conn.execute(
        "SELECT id, ts_utc_original FROM events WHERE case_id = ?",
        (case_id,),
    ).fetchall()
    orig_ts_map: dict[int, Optional[datetime]] = {
        int(r["id"]): _parse_iso(r["ts_utc_original"]) for r in orig_rows
    }

    ref_by_source: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in all_events:
        if e["source_id"] != source_id and e["ts_dt"] is not None and e["flag"] != "AMBIGUOUS_DATE":
            ref_by_source[e["source_name"]].append(e)

    # Prefer physical/badge or high-confidence reference sources
    best_source_name: Optional[str] = None
    best_pairs: list[dict[str, Any]] = []
    best_score = -1

    for ref_name, ref_events in ref_by_source.items():
        candidate_pairs: list[dict[str, Any]] = []
        used_ref: set[int] = set()

        for te in target_events:
            t_orig = orig_ts_map.get(te["id"])
            if not t_orig:
                continue
            t_people = {v for t, v in te["entities"] if t == "person"}
            t_locs = {v for t, v in te["entities"] if t == "location"}
            if not t_people or not t_locs:
                continue

            closest_pair = None
            closest_abs = max_pair_diff_seconds + 1.0

            for re_ev in ref_events:
                if re_ev["id"] in used_ref:
                    continue
                r_dt = re_ev["ts_dt"]
                if not r_dt:
                    continue
                r_people = {v for t, v in re_ev["entities"] if t == "person"}
                r_locs = {v for t, v in re_ev["entities"] if t == "location"}
                shared_p = t_people & r_people
                shared_l = t_locs & r_locs
                if not (shared_p and shared_l):
                    continue

                # Offset needed on target original timestamp to match reference adjusted timestamp
                delta = (r_dt - t_orig).total_seconds()
                if abs(delta) <= max_pair_diff_seconds and abs(delta) < closest_abs:
                    closest_abs = abs(delta)
                    closest_pair = {
                        "target_event_id": te["id"],
                        "target_desc": te["description"],
                        "target_ts_original": t_orig.isoformat(),
                        "ref_event_id": re_ev["id"],
                        "ref_source": ref_name,
                        "ref_desc": re_ev["description"],
                        "ref_ts": r_dt.isoformat(),
                        "person": sorted(shared_p)[0],
                        "location": sorted(shared_l)[0],
                        "delta_seconds": round(delta, 1),
                    }

            if closest_pair is not None:
                used_ref.add(closest_pair["ref_event_id"])
                candidate_pairs.append(closest_pair)

        # Rank reference source by number of consistent matches (preferring badge/physical access)
        score = len(candidate_pairs)
        if candidate_pairs:
            deltas = [p["delta_seconds"] for p in candidate_pairs]
            spread = statistics.pstdev(deltas) if len(deltas) > 1 else 0.0
            if spread < 60.0:
                score += 5
            if "badge" in ref_name.lower():
                score += 2
        if score > best_score and len(candidate_pairs) >= 1:
            best_score = score
            best_source_name = ref_name
            best_pairs = candidate_pairs

    if not best_pairs:
        return {
            "source_id": source_id,
            "source_name": src_row["name"],
            "current_offset_seconds": float(src_row["clock_offset_seconds"]),
            "suggested_offset_seconds": float(src_row["clock_offset_seconds"]),
            "reference_source": None,
            "confidence": 0.0,
            "message": "No matching same-person/same-location pairs found within 15 minutes.",
            "matched_pairs": [],
        }

    deltas = [p["delta_seconds"] for p in best_pairs]
    median_offset = round(float(statistics.median(deltas)), 1)
    spread = statistics.pstdev(deltas) if len(deltas) > 1 else 0.0
    conf = round(max(0.35, min(0.98, (len(best_pairs) / 6.0) * (1.0 - min(spread, 120.0) / 300.0))), 2)

    direction = "fast" if median_offset < 0 else "slow" if median_offset > 0 else "in sync"
    abs_sec = abs(median_offset)
    msg = (
        f"Source clock appears ~{abs_sec:.0f}s {direction} compared to {best_source_name} "
        f"across {len(best_pairs)} matched event pairs (apply {median_offset:+.0f}s offset to align)."
        if median_offset != 0
        else f"Source appears in sync with {best_source_name} across {len(best_pairs)} matched pairs."
    )

    return {
        "source_id": source_id,
        "source_name": src_row["name"],
        "current_offset_seconds": float(src_row["clock_offset_seconds"]),
        "suggested_offset_seconds": median_offset,
        "reference_source": best_source_name,
        "confidence": conf,
        "message": msg,
        "matched_pairs": best_pairs[:10],
    }


# Sources treated as normally continuous (eligible for LOG_GAP tampering detection)
CONTINUOUS_SOURCE_TYPES = {"cctv", "syslog", "heartbeat", "monitoring"}
CONTINUOUS_SOURCE_NAMES = {"cctv_events", "auth_syslog"}

# Physical building grouping for plausible movement / conflict detection
LOCATION_BUILDING = {
    "lobby": "main_building",
    "corridor_b": "main_building",
    "server_room": "main_building",
    "cafeteria": "main_building",
    "noc": "main_building",
    "stairwell": "main_building",
    "parking_gate": "exterior_parking",
    "roof_access": "roof",
}


def is_continuous_source(source_name: str, source_type: str) -> bool:
    """Return True if a source emits events continuously enough for gap detection."""
    return (
        (source_type or "").strip().lower() in CONTINUOUS_SOURCE_TYPES
        or (source_name or "").strip().lower() in CONTINUOUS_SOURCE_NAMES
    )


def detect_anomalies(
    conn: sqlite3.Connection,
    case_id: Optional[int] = None,
    gap_threshold_minutes: float = 10.0,
    conflict_window_minutes: float = 3.0,
) -> list[dict[str, Any]]:
    """
    Detect forensic anomalies using adjusted timestamps (reflecting clock skew):
      (a) LOG_GAP: unexpected silence longer than gap_threshold_minutes ONLY in
          continuous sources (e.g. cctv_events, auth_syslog — not firewall/phone).
      (b) LOCATION_CONFLICT: same person observed in different buildings/zones
          (e.g. main_building vs exterior_parking) within conflict_window_minutes.
    """
    events = _load_events_with_entities(conn, case_id=case_id)
    anomalies: list[dict[str, Any]] = []

    # (a) Log Gaps per continuous source only
    by_source: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for e in events:
        if e["ts_dt"] is not None and e["flag"] != "AMBIGUOUS_DATE":
            if is_continuous_source(e["source_name"], e["source_type"]):
                by_source[e["source_id"]].append(e)

    gap_threshold_sec = float(gap_threshold_minutes) * 60.0
    for src_id, src_events in by_source.items():
        if len(src_events) < 5:
            continue
        src_events.sort(key=lambda x: x["ts_dt"])
        intervals = [
            (src_events[i]["ts_dt"] - src_events[i - 1]["ts_dt"]).total_seconds()
            for i in range(1, len(src_events))
        ]
        positive_intervals = [iv for iv in intervals if iv > 0]
        if not positive_intervals:
            continue
        median_iv = float(statistics.median(positive_intervals))
        # Ensure source cadence is genuinely continuous (median <= 5 minutes)
        if median_iv > 300.0:
            continue

        for i in range(1, len(src_events)):
            diff_sec = (src_events[i]["ts_dt"] - src_events[i - 1]["ts_dt"]).total_seconds()
            if diff_sec >= gap_threshold_sec and diff_sec >= median_iv * 3.0:
                mins = diff_sec / 60.0
                src_name = src_events[i]["source_name"]
                anomalies.append(
                    {
                        "id": f"gap-{src_id}-{src_events[i - 1]['id']}-{src_events[i]['id']}",
                        "type": "LOG_GAP",
                        "severity": "high" if diff_sec >= 600.0 else "medium",
                        "title": f"Suspicious {mins:.1f}m gap in {src_name}",
                        "description": (
                            f"No events logged in continuous source {src_name} for {mins:.1f} minutes "
                            f"(normal median cadence: {median_iv / 60.0:.1f}m). "
                            f"Possible camera blackout or log tampering."
                        ),
                        "source_name": src_name,
                        "event_id": src_events[i]["id"],
                        "related_event_ids": [src_events[i - 1]["id"], src_events[i]["id"]],
                        "start_ts": src_events[i - 1]["ts_utc_adjusted"],
                        "end_ts": src_events[i]["ts_utc_adjusted"],
                        "duration_seconds": round(diff_sec, 1),
                    }
                )

    # (b) Location Conflicts using building adjacency map and adjusted timestamps
    conflict_window_sec = float(conflict_window_minutes) * 60.0
    by_person: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in events:
        if e["ts_dt"] is None or e["flag"] == "AMBIGUOUS_DATE":
            continue
        people = {v for t, v in e["entities"] if t == "person"}
        locs = {v for t, v in e["entities"] if t == "location"}
        if not people or not locs:
            continue
        for p in people:
            by_person[p].append(e)

    seen_conflicts: set[tuple[str, str, str, int]] = set()
    for person, p_events in by_person.items():
        p_events.sort(key=lambda x: x["ts_dt"])
        for i in range(len(p_events)):
            ea = p_events[i]
            locs_a = {v for t, v in ea["entities"] if t == "location"}
            for j in range(i + 1, len(p_events)):
                eb = p_events[j]
                diff_sec = (eb["ts_dt"] - ea["ts_dt"]).total_seconds()
                if diff_sec > conflict_window_sec:
                    break
                locs_b = {v for t, v in eb["entities"] if t == "location"}
                if not (locs_a and locs_b and not (locs_a & locs_b)):
                    continue

                loc_a = sorted(locs_a)[0]
                loc_b = sorted(locs_b)[0]
                bldg_a = LOCATION_BUILDING.get(loc_a.lower(), loc_a.lower())
                bldg_b = LOCATION_BUILDING.get(loc_b.lower(), loc_b.lower())

                # Same building (lobby, corridor_b, server_room, etc.) is plausible movement
                if bldg_a == bldg_b:
                    continue

                # Cross-building (e.g. server_room in main_building vs parking_gate outside)
                bucket = int(ea["ts_dt"].timestamp() // 300)
                pair_key = tuple(sorted([loc_a, loc_b]))
                dedup_key = (person, pair_key[0], pair_key[1], bucket)
                if dedup_key in seen_conflicts:
                    continue
                seen_conflicts.add(dedup_key)

                anomalies.append(
                    {
                        "id": f"conflict-{person}-{ea['id']}-{eb['id']}",
                        "type": "LOCATION_CONFLICT",
                        "severity": "high",
                        "title": f"Conflict: {person} in {loc_a} & {loc_b}",
                        "description": (
                            f"{person} appears in separate zones '{loc_a}' ({bldg_a}, {ea['source_name']}) and "
                            f"'{loc_b}' ({bldg_b}, {eb['source_name']}) only {diff_sec:.0f}s apart. "
                            f"Possible cloned badge, spoofed device, or fabricated alibi."
                        ),
                        "person": person,
                        "locations": [loc_a, loc_b],
                        "event_id": eb["id"],
                        "related_event_ids": [ea["id"], eb["id"]],
                        "start_ts": ea["ts_utc_adjusted"],
                        "end_ts": eb["ts_utc_adjusted"],
                        "duration_seconds": round(diff_sec, 1),
                    }
                )

    anomalies.sort(key=lambda a: (0 if a["severity"] == "high" else 1, a["start_ts"] or ""))
    return anomalies
