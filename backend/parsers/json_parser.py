"""JSON / JSONL forensic log parser with exact record-index preservation."""

from __future__ import annotations

import json
from typing import Any

from parsers.field_mapping import map_record


def parse_json_bytes(content: bytes, source_type: str = "json") -> list[dict[str, Any]]:
    """
    Parse JSON array, wrapped object (events/records/logs/data), or JSONL into
    standardized records with 1-based source_row indices.
    """
    text = content.decode("utf-8-sig", errors="replace").strip()
    if not text:
        return []

    raw_items: list[dict[str, Any]] = []
    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            raw_items = [item for item in parsed if isinstance(item, dict)]
        elif isinstance(parsed, dict):
            # Support common envelope keys
            for key in ("events", "records", "logs", "data", "items"):
                if key in parsed and isinstance(parsed[key], list):
                    raw_items = [item for item in parsed[key] if isinstance(item, dict)]
                    break
            if not raw_items:
                raw_items = [parsed]
    except json.JSONDecodeError:
        # Try JSON Lines (NDJSON)
        for line in text.splitlines():
            line_s = line.strip()
            if not line_s:
                continue
            try:
                obj = json.loads(line_s)
                if isinstance(obj, dict):
                    raw_items.append(obj)
            except json.JSONDecodeError:
                continue

    records: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_items, start=1):
        mapped = map_record(item, source_type=source_type)
        mapped["source_row"] = idx
        records.append(mapped)

    return records
