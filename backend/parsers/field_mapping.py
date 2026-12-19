"""Field mapping layer translating heterogeneous log schemas into one standard event."""

from __future__ import annotations

from typing import Any, Optional

# Canonical field -> candidate column/key aliases (matched case-insensitively)
FIELD_ALIASES: dict[str, list[str]] = {
    "timestamp": [
        "timestamp",
        "ts",
        "time",
        "datetime",
        "event_time",
        "swipe_time",
        "epoch_ts",
        "log_time",
        "record_time",
        "created_at",
        "date",
        "occurred_at",
    ],
    "person": [
        "user",
        "username",
        "employee",
        "subject",
        "subscriber",
        "person",
        "actor",
        "owner",
        "account",
        "badge_owner",
    ],
    "ip": [
        "src_ip",
        "ip_addr",
        "client_ip",
        "ip",
        "source_ip",
        "remote_ip",
        "dst_ip",
        "dest_ip",
        "addr",
    ],
    "device": [
        "device",
        "device_id",
        "host",
        "hostname",
        "camera_id",
        "terminal",
        "asset",
        "workstation",
        "endpoint",
        "machine",
    ],
    "location": [
        "location",
        "door_location",
        "zone",
        "cell_location",
        "room",
        "site",
        "area",
        "place",
        "door",
    ],
    "action": [
        "action",
        "event",
        "event_type",
        "process",
        "activity",
        "method",
        "op",
    ],
    "description": [
        "description",
        "message",
        "summary",
        "detail",
        "details",
        "notes",
        "msg",
        "reason",
    ],
}


def _find_value(lowered: dict[str, Any], aliases: list[str]) -> Optional[Any]:
    for alias in aliases:
        if alias in lowered:
            val = lowered[alias]
            if val is not None and str(val).strip() != "":
                return val
    return None


def _find_all_values(lowered: dict[str, Any], aliases: list[str]) -> list[str]:
    found: list[str] = []
    for alias in aliases:
        if alias in lowered:
            val = lowered[alias]
            if val is not None and str(val).strip() != "":
                s = str(val).strip()
                if s not in found:
                    found.append(s)
    return found


def map_record(raw_record: dict[str, Any], source_type: str = "generic") -> dict[str, Any]:
    """
    Map an arbitrary CSV/JSON record into standardized event fields while keeping
    the original raw_record untouched for forensic traceability.
    """
    lowered = {str(k).strip().lower(): v for k, v in raw_record.items()}

    raw_ts = _find_value(lowered, FIELD_ALIASES["timestamp"])
    person_vals = _find_all_values(lowered, FIELD_ALIASES["person"])
    ip_vals = _find_all_values(lowered, FIELD_ALIASES["ip"])
    device_vals = _find_all_values(lowered, FIELD_ALIASES["device"])
    location_vals = _find_all_values(lowered, FIELD_ALIASES["location"])
    action = _find_value(lowered, FIELD_ALIASES["action"])
    desc = _find_value(lowered, FIELD_ALIASES["description"])

    # Build a crisp human-readable description when missing or sparse
    parts: list[str] = []
    if desc:
        parts.append(str(desc).strip())
    elif action:
        actor = person_vals[0] if person_vals else "unknown"
        loc = f" at {location_vals[0]}" if location_vals else ""
        parts.append(f"[{source_type}] {actor} -> {action}{loc}")
    else:
        parts.append(f"[{source_type}] Event recorded")

    if action and desc and str(action).lower() not in str(desc).lower():
        description = f"{str(action).upper()}: {parts[0]}"
    else:
        description = parts[0]

    return {
        "raw_timestamp": "" if raw_ts is None else str(raw_ts).strip(),
        "description": description,
        "mapped_entities": {
            "person": person_vals,
            "ip": ip_vals,
            "device": device_vals,
            "location": location_vals,
        },
        "action": "" if action is None else str(action).strip(),
        "raw_record": raw_record,
    }
