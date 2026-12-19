"""Entity extraction combining field mapping with deterministic regex patterns."""

from __future__ import annotations

import re
from typing import Any

# Regex extractors for forensic indicators embedded in free-text descriptions/logs
RE_IPV4 = re.compile(
    r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b"
)
RE_DEVICE = re.compile(
    r"\b(?:LAPTOP|SRV|WS|CAM|TERM|USB|IPHONE|PIXEL|GALAXY|PC|NODE)[-_][A-Z0-9][A-Z0-9\-_]*\b",
    re.IGNORECASE,
)
RE_PERSON = re.compile(r"\b[a-z]{2,15}\.[a-z]{1,10}\b")
RE_LOCATION = re.compile(
    r"\b(server_room|parking_gate|corridor_b|lobby|cafeteria|noc|data_center|stairwell|roof_access)\b",
    re.IGNORECASE,
)

# Ignore common dotted non-person tokens (extensions, versions, filenames)
PERSON_STOPWORDS = {
    "tar.gz",
    "auth.log",
    "backups.tar",
    "e.g",
    "i.e",
    "vs.code",
    "com.au",
    "co.in",
    "gov.in",
}

ENTITY_NORMALIZE_LOWER = {"person", "location"}
ENTITY_NORMALIZE_UPPER = {"device"}


def _clean_entity(entity_type: str, raw_val: str) -> str:
    val = raw_val.strip()
    if entity_type in ENTITY_NORMALIZE_LOWER:
        return val.lower()
    if entity_type in ENTITY_NORMALIZE_UPPER:
        return val.upper()
    return val


def extract_entities(
    mapped_entities: dict[str, list[str]],
    text_blob: str = "",
    raw_record: dict[str, Any] | None = None,
) -> list[tuple[str, str]]:
    """
    Return deduplicated list of (entity_type, entity_value) tuples extracted
    from mapped schema columns plus regex scanning of descriptions/raw fields.
    """
    found: set[tuple[str, str]] = set()

    # 1. Entities directly mapped from structured fields
    for entity_type in ("person", "ip", "device", "location"):
        for val in mapped_entities.get(entity_type, []):
            if not val:
                continue
            cleaned = _clean_entity(entity_type, str(val))
            if cleaned:
                found.add((entity_type, cleaned))

    # Build combined searchable text from description and raw record values
    parts = [text_blob or ""]
    if raw_record:
        for v in raw_record.values():
            if v is not None:
                parts.append(str(v))
    haystack = " ".join(parts)

    # 2. Regex: IPv4 addresses
    for ip_match in RE_IPV4.findall(haystack):
        found.add(("ip", ip_match.strip()))

    # 3. Regex: Device identifiers
    for dev_match in RE_DEVICE.findall(haystack):
        cleaned = _clean_entity("device", dev_match)
        if cleaned:
            found.add(("device", cleaned))

    # 4. Regex: Known facility locations
    for loc_match in RE_LOCATION.findall(haystack):
        cleaned = _clean_entity("location", loc_match)
        if cleaned:
            found.add(("location", cleaned))

    # 5. Regex: Dotted usernames (e.g. rahul.k, priya.s, vikram.m)
    for person_match in RE_PERSON.findall(haystack.lower()):
        if person_match in PERSON_STOPWORDS:
            continue
        # Skip matches that are clearly file extensions
        if person_match.endswith((".gz", ".log", ".csv", ".json", ".zip", ".txt", ".py", ".ts", ".js")):
            continue
        if len(person_match.split(".")[0]) >= 3:
            found.add(("person", person_match))

    return sorted(found)
