"""Forensic timestamp normalizer with confidence scoring and ambiguity tracking."""

from __future__ import annotations

import math
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from dateutil import parser as dateutil_parser

# Common timezone abbreviations mapped to IANA names or fixed UTC offsets
TZ_ABBREV_MAP: dict[str, str | int] = {
    "UTC": "UTC",
    "GMT": "UTC",
    "Z": "UTC",
    "IST": "Asia/Kolkata",
    "EST": -5 * 3600,
    "EDT": -4 * 3600,
    "CST": -6 * 3600,
    "CDT": -5 * 3600,
    "MST": -7 * 3600,
    "MDT": -6 * 3600,
    "PST": -8 * 3600,
    "PDT": -7 * 3600,
    "BST": 1 * 3600,
    "CET": 1 * 3600,
    "CEST": 2 * 3600,
    "SGT": 8 * 3600,
    "JST": 9 * 3600,
    "AEST": 10 * 3600,
}

# Precompiled regexes for deterministic forensic format detection
RE_NUMERIC_EPOCH = re.compile(r"^\s*-?\d+(?:\.\d+)?\s*$")
RE_ISO_WITH_TZ = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}:?\d{2})$",
    re.IGNORECASE,
)
RE_ISO_NAIVE = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$"
)
RE_SLASH_DASH = re.compile(
    r"^(\d{1,2})([/\-])(\d{1,2})\2(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?(?:\s+([A-Z]{2,5}|[+-]\d{2}:?\d{2}))?$",
    re.IGNORECASE,
)
RE_SYSLOG_NO_YEAR = re.compile(
    r"^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})$"
)
RE_DAY_MON_YEAR = re.compile(
    r"^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?(?:\s+([A-Z]{2,5}|[+-]\d{2}:?\d{2}))?$",
    re.IGNORECASE,
)
RE_RFC2822 = re.compile(
    r"^(?:[A-Za-z]{3},\s*)?\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:[+-]\d{4}|UTC|GMT|UT|[A-Z]{2,4})$",
    re.IGNORECASE,
)

MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def resolve_tz(tz_name: Optional[str]) -> tuple[timezone | ZoneInfo, str]:
    """Resolve an IANA timezone name, offset string, or abbreviation."""
    if not tz_name or not str(tz_name).strip():
        return timezone.utc, "UTC"

    cleaned = str(tz_name).strip()
    upper = cleaned.upper()

    if upper in TZ_ABBREV_MAP:
        mapped = TZ_ABBREV_MAP[upper]
        if isinstance(mapped, int):
            return timezone(timedelta(seconds=mapped)), upper
        cleaned = mapped

    # Handle explicit numeric offset like +05:30 or +0530
    offset_match = re.match(r"^([+-])(\d{2}):?(\d{2})$", cleaned)
    if offset_match:
        sign = 1 if offset_match.group(1) == "+" else -1
        hours = int(offset_match.group(2))
        minutes = int(offset_match.group(3))
        label = f"{offset_match.group(1)}{hours:02d}:{minutes:02d}"
        return timezone(timedelta(seconds=sign * (hours * 3600 + minutes * 60))), label

    try:
        return ZoneInfo(cleaned), cleaned
    except ZoneInfoNotFoundError:
        try:
            import pytz  # type: ignore

            return pytz.timezone(cleaned), cleaned  # pragma: no cover
        except Exception:
            return timezone.utc, "UTC"


def _to_utc_iso(dt: datetime) -> str:
    """Convert an aware datetime to canonical ISO-8601 UTC string."""
    utc_dt = dt.astimezone(timezone.utc)
    if utc_dt.microsecond:
        return utc_dt.isoformat()
    return utc_dt.replace(microsecond=0).isoformat()


def _apply_tz(dt: datetime, tz_obj: Any) -> datetime:
    """Attach timezone safely whether ZoneInfo, datetime.timezone, or pytz."""
    if hasattr(tz_obj, "localize") and dt.tzinfo is None:
        return tz_obj.localize(dt)
    return dt.replace(tzinfo=tz_obj)


def _to_24h(hour: int, ampm: Optional[str]) -> int:
    if not ampm:
        return hour
    ampm_u = ampm.upper()
    if ampm_u == "AM":
        return 0 if hour == 12 else hour
    if ampm_u == "PM":
        return 12 if hour == 12 else hour + 12
    return hour


def _build_result(
    ts_utc: Optional[str],
    confidence: float,
    flag: str,
    interpretation: str,
    alternatives: Optional[list[dict[str, str]]] = None,
) -> dict[str, Any]:
    return {
        "ts_utc": ts_utc,
        "confidence": round(float(confidence), 2),
        "flag": flag,
        "interpretation": interpretation,
        "alternatives": alternatives or [],
    }


def _pick_context_date(
    d1: date,
    d2: date,
    context_dates: Optional[Iterable[date]],
) -> tuple[Optional[str], Optional[str]]:
    """
    If context dates clearly favor one candidate (within 2 days while the other
    is >10 days away, or exact date match against dominant date), return
    ('dmy' | 'mdy', reason). Otherwise return (None, None).
    """
    if not context_dates:
        return None, None
    dates_list = list(context_dates)
    if not dates_list:
        return None, None

    dominant, _ = Counter(dates_list).most_common(1)[0]
    dist1 = abs((d1 - dominant).days)
    dist2 = abs((d2 - dominant).days)

    if dist1 == 0 and dist2 > 0:
        return "dmy", f"exact match with dominant context date {dominant.isoformat()}"
    if dist2 == 0 and dist1 > 0:
        return "mdy", f"exact match with dominant context date {dominant.isoformat()}"
    if dist1 <= 2 and dist2 >= 10:
        return "dmy", f"within {dist1}d of context date {dominant.isoformat()} (alternative is {dist2}d away)"
    if dist2 <= 2 and dist1 >= 10:
        return "mdy", f"within {dist2}d of context date {dominant.isoformat()} (alternative is {dist1}d away)"
    return None, None


def extract_context_dates(
    raw_values: Iterable[Any],
    source_default_tz: str = "UTC",
) -> tuple[list[date], Optional[int]]:
    """First-pass scan collecting high-confidence dates to disambiguate batch timestamps."""
    dates: list[date] = []
    for val in raw_values:
        res = normalize(val, source_default_tz=source_default_tz)
        if res["ts_utc"] and res["confidence"] >= 0.70 and res["flag"] not in (
            "AMBIGUOUS_DATE",
            "ASSUMED_YEAR",
            "INVALID_TIMESTAMP",
        ):
            try:
                parsed = datetime.fromisoformat(res["ts_utc"])
                dates.append(parsed.date())
            except ValueError:
                continue
    ref_year: Optional[int] = None
    if dates:
        ref_year = Counter(d.year for d in dates).most_common(1)[0][0]
    return dates, ref_year


def normalize(
    raw_value: Any,
    source_default_tz: str = "UTC",
    context_dates: Optional[Iterable[date]] = None,
    reference_year: Optional[int] = None,
) -> dict[str, Any]:
    """
    Normalize a raw forensic timestamp into UTC ISO-8601 with confidence, flag,
    human-readable interpretation, and alternative candidate timestamps.
    """
    if raw_value is None or (isinstance(raw_value, float) and math.isnan(raw_value)):
        return _build_result(
            ts_utc=None,
            confidence=0.0,
            flag="INVALID_TIMESTAMP",
            interpretation="Empty or missing timestamp value.",
        )

    raw_str = str(raw_value).strip()
    if not raw_str:
        return _build_result(
            ts_utc=None,
            confidence=0.0,
            flag="INVALID_TIMESTAMP",
            interpretation="Blank timestamp string.",
        )

    default_tz, default_tz_label = resolve_tz(source_default_tz)

    # 1. Numeric Unix epoch (seconds or milliseconds)
    if RE_NUMERIC_EPOCH.match(raw_str):
        try:
            num = float(raw_str)
            abs_num = abs(num)
            if abs_num >= 1e14:
                # Microseconds
                dt = datetime.fromtimestamp(num / 1_000_000.0, tz=timezone.utc)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=0.97,
                    flag="EPOCH_US",
                    interpretation=f"Parsed as Unix epoch microseconds ({raw_str}).",
                )
            if abs_num >= 1e11:
                # Milliseconds (e.g. 1773506400000)
                dt = datetime.fromtimestamp(num / 1000.0, tz=timezone.utc)
                alt_sec = None
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=0.98,
                    flag="EPOCH_MS",
                    interpretation=f"Parsed as Unix epoch milliseconds ({raw_str} ms -> {num / 1000.0:.3f} s UTC).",
                    alternatives=[] if alt_sec is None else [alt_sec],
                )
            if abs_num >= 1e8:
                # Seconds (e.g. 1773506280)
                dt = datetime.fromtimestamp(num, tz=timezone.utc)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=1.0,
                    flag="OK",
                    interpretation=f"Parsed as Unix epoch seconds ({raw_str} s UTC).",
                )
        except (ValueError, OverflowError, OSError):
            pass

    # 2. ISO-8601 with explicit Z or numeric offset
    m_iso_tz = RE_ISO_WITH_TZ.match(raw_str)
    if m_iso_tz:
        try:
            y, mo, d, hh, mm, ss, frac, tz_tok = m_iso_tz.groups()
            micro = int((frac or "0")[:6].ljust(6, "0"))
            tz_obj, tz_lbl = resolve_tz(tz_tok)
            dt = datetime(int(y), int(mo), int(d), int(hh), int(mm), int(ss or 0), micro, tzinfo=tz_obj)
            return _build_result(
                ts_utc=_to_utc_iso(dt),
                confidence=0.98,
                flag="OK",
                interpretation=f"Parsed as ISO-8601 with explicit timezone offset ({tz_lbl}).",
            )
        except ValueError as exc:
            return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid ISO-8601 date: {exc}")

    # 3. ISO-8601 without timezone (naive)
    m_iso_naive = RE_ISO_NAIVE.match(raw_str)
    if m_iso_naive:
        try:
            y, mo, d, hh, mm, ss, frac = m_iso_naive.groups()
            micro = int((frac or "0")[:6].ljust(6, "0"))
            naive_dt = datetime(int(y), int(mo), int(d), int(hh), int(mm), int(ss or 0), micro)
            local_dt = _apply_tz(naive_dt, default_tz)
            alts = []
            if default_tz_label.upper() != "UTC":
                utc_alt = naive_dt.replace(tzinfo=timezone.utc)
                alts.append({
                    "ts_utc": _to_utc_iso(utc_alt),
                    "label": "If timestamp were already UTC",
                })
            return _build_result(
                ts_utc=_to_utc_iso(local_dt),
                confidence=0.70,
                flag="ASSUMED_TIMEZONE",
                interpretation=f"Parsed as ISO-like timestamp without timezone; assumed source default timezone {default_tz_label}.",
                alternatives=alts,
            )
        except ValueError as exc:
            return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid ISO date: {exc}")

    # 4. RFC 2822 (e.g. "Sat, 14 Mar 2026 22:21:40 +0530")
    if RE_RFC2822.match(raw_str):
        try:
            dt = parsedate_to_datetime(raw_str)
            if dt.tzinfo is None:
                dt = _apply_tz(dt, default_tz)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=0.72,
                    flag="ASSUMED_TIMEZONE",
                    interpretation=f"Parsed as RFC 2822 without timezone offset; assumed {default_tz_label}.",
                )
            return _build_result(
                ts_utc=_to_utc_iso(dt),
                confidence=0.96,
                flag="OK",
                interpretation="Parsed as RFC 2822 timestamp with explicit timezone offset.",
            )
        except (TypeError, ValueError):
            pass

    # 5. Verbose day-month-year with optional timezone name (e.g. "14 Mar 2026 22:05:11 IST")
    m_dmy_word = RE_DAY_MON_YEAR.match(raw_str)
    if m_dmy_word:
        day_s, mon_s, year_s, hh_s, mm_s, ss_s, ampm, tz_tok = m_dmy_word.groups()
        month_num = MONTH_MAP.get(mon_s.lower())
        if month_num:
            try:
                hour = _to_24h(int(hh_s), ampm)
                naive_dt = datetime(int(year_s), month_num, int(day_s), hour, int(mm_s), int(ss_s or 0))
                if tz_tok:
                    tz_obj, tz_lbl = resolve_tz(tz_tok)
                    dt = _apply_tz(naive_dt, tz_obj)
                    return _build_result(
                        ts_utc=_to_utc_iso(dt),
                        confidence=0.95,
                        flag="OK",
                        interpretation=f"Parsed as day-month-year format with explicit timezone '{tz_tok}' ({tz_lbl}).",
                    )
                dt = _apply_tz(naive_dt, default_tz)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=0.72,
                    flag="ASSUMED_TIMEZONE",
                    interpretation=f"Parsed as day-month-year format without timezone; assumed {default_tz_label}.",
                )
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid date value: {exc}")

    # 6. Slash/dash numeric dates: dd/mm/yyyy or mm/dd/yyyy (12h or 24h)
    m_sd = RE_SLASH_DASH.match(raw_str)
    if m_sd:
        p1_s, sep, p2_s, year_s, hh_s, mm_s, ss_s, ampm, tz_tok = m_sd.groups()
        p1, p2, year = int(p1_s), int(p2_s), int(year_s)
        hour = _to_24h(int(hh_s), ampm)
        minute = int(mm_s)
        second = int(ss_s or 0)
        clock_label = "12h" if ampm else "24h"

        if tz_tok:
            tz_obj, tz_lbl = resolve_tz(tz_tok)
            has_explicit_tz = True
        else:
            tz_obj, tz_lbl = default_tz, default_tz_label
            has_explicit_tz = False

        base_conf = 0.94 if has_explicit_tz else 0.70
        base_flag = "OK" if has_explicit_tz else "ASSUMED_TIMEZONE"
        tz_note = f"explicit timezone {tz_lbl}" if has_explicit_tz else f"assumed source default timezone {tz_lbl}"

        # Unambiguously dd/mm/yyyy (first > 12)
        if p1 > 12 and p2 <= 12:
            try:
                dt = _apply_tz(datetime(year, p2, p1, hour, minute, second), tz_obj)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=base_conf,
                    flag=base_flag,
                    interpretation=f"Parsed unambiguously as dd{sep}mm{sep}yyyy ({clock_label}) since {p1} > 12; {tz_note}.",
                )
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid dd/mm/yyyy date: {exc}")

        # Unambiguously mm/dd/yyyy (second > 12)
        if p2 > 12 and p1 <= 12:
            try:
                dt = _apply_tz(datetime(year, p1, p2, hour, minute, second), tz_obj)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=base_conf,
                    flag=base_flag,
                    interpretation=f"Parsed unambiguously as mm{sep}dd{sep}yyyy ({clock_label}) since {p2} > 12; {tz_note}.",
                )
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid mm/dd/yyyy date: {exc}")

        # Same day and month (e.g. 03/03/2026) -> not ambiguous
        if p1 == p2 and 1 <= p1 <= 12:
            try:
                dt = _apply_tz(datetime(year, p1, p2, hour, minute, second), tz_obj)
                return _build_result(
                    ts_utc=_to_utc_iso(dt),
                    confidence=base_conf,
                    flag=base_flag,
                    interpretation=f"Parsed as {year}-{p1:02d}-{p2:02d} ({clock_label}, day=month so no ambiguity); {tz_note}.",
                )
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid date: {exc}")

        # Ambiguous: both <= 12 and p1 != p2
        if 1 <= p1 <= 12 and 1 <= p2 <= 12:
            try:
                dt_dmy = _apply_tz(datetime(year, p2, p1, hour, minute, second), tz_obj)
                dt_mdy = _apply_tz(datetime(year, p1, p2, hour, minute, second), tz_obj)
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid ambiguous date: {exc}")

            utc_dmy = _to_utc_iso(dt_dmy)
            utc_mdy = _to_utc_iso(dt_mdy)

            chosen, reason = _pick_context_date(dt_dmy.date(), dt_mdy.date(), context_dates)
            if chosen == "dmy":
                return _build_result(
                    ts_utc=utc_dmy,
                    confidence=0.62,
                    flag="AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT",
                    interpretation=(
                        f"Ambiguous numeric date '{p1:02d}{sep}{p2:02d}{sep}{year}' resolved as dd{sep}mm{sep}yyyy "
                        f"({dt_dmy.strftime('%d %b %Y')}) using {reason}; {tz_note}."
                    ),
                    alternatives=[
                        {
                            "ts_utc": utc_mdy,
                            "label": f"mm{sep}dd{sep}yyyy interpretation ({dt_mdy.strftime('%d %b %Y')})",
                        }
                    ],
                )
            if chosen == "mdy":
                return _build_result(
                    ts_utc=utc_mdy,
                    confidence=0.62,
                    flag="AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT",
                    interpretation=(
                        f"Ambiguous numeric date '{p1:02d}{sep}{p2:02d}{sep}{year}' resolved as mm{sep}dd{sep}yyyy "
                        f"({dt_mdy.strftime('%d %b %Y')}) using {reason}; {tz_note}."
                    ),
                    alternatives=[
                        {
                            "ts_utc": utc_dmy,
                            "label": f"dd{sep}mm{sep}yyyy interpretation ({dt_dmy.strftime('%d %b %Y')})",
                        }
                    ],
                )

            # Unresolved ambiguity: store primary as dd/mm/yyyy (IST/non-US convention when default tz is not US)
            # and expose BOTH candidate UTC times explicitly in alternatives!
            prefer_mdy = "AMERICA/" in default_tz_label.upper() or default_tz_label.upper() in ("EST", "EDT", "PST", "PDT", "CST", "CDT", "MST", "MDT")
            primary_utc = utc_mdy if prefer_mdy else utc_dmy
            primary_fmt = f"mm{sep}dd{sep}yyyy ({dt_mdy.strftime('%d %b %Y')})" if prefer_mdy else f"dd{sep}mm{sep}yyyy ({dt_dmy.strftime('%d %b %Y')})"
            return _build_result(
                ts_utc=primary_utc,
                confidence=0.50,
                flag="AMBIGUOUS_DATE",
                interpretation=(
                    f"AMBIGUOUS day/month in '{raw_str}': could be {dt_dmy.strftime('%d %b %Y')} (dd{sep}mm{sep}yyyy) "
                    f"or {dt_mdy.strftime('%d %b %Y')} (mm{sep}dd{sep}yyyy). Tentatively ordered using {primary_fmt} "
                    f"with {tz_note}. Both candidate UTC timestamps are preserved."
                ),
                alternatives=[
                    {
                        "ts_utc": utc_dmy,
                        "label": f"dd{sep}mm{sep}yyyy: {dt_dmy.strftime('%Y-%m-%d %H:%M:%S')} {tz_lbl}",
                    },
                    {
                        "ts_utc": utc_mdy,
                        "label": f"mm{sep}dd{sep}yyyy: {dt_mdy.strftime('%Y-%m-%d %H:%M:%S')} {tz_lbl}",
                    },
                ],
            )

    # 7. Syslog format without year (e.g. "Mar 14 22:07:31")
    m_sys = RE_SYSLOG_NO_YEAR.match(raw_str)
    if m_sys:
        mon_s, day_s, hh_s, mm_s, ss_s = m_sys.groups()
        month_num = MONTH_MAP.get(mon_s.lower())
        if month_num:
            if reference_year is not None:
                assumed_year = int(reference_year)
                year_source = f"inferred year {assumed_year} from incident logs"
            elif context_dates:
                years = [d.year for d in context_dates]
                assumed_year = Counter(years).most_common(1)[0][0]
                year_source = f"inferred year {assumed_year} from context logs"
            else:
                assumed_year = datetime.now(timezone.utc).year
                year_source = f"assumed current year {assumed_year}"
            try:
                naive_dt = datetime(assumed_year, month_num, int(day_s), int(hh_s), int(mm_s), int(ss_s))
                local_dt = _apply_tz(naive_dt, default_tz)
                prev_dt = _apply_tz(datetime(assumed_year - 1, month_num, int(day_s), int(hh_s), int(mm_s), int(ss_s)), default_tz)
                return _build_result(
                    ts_utc=_to_utc_iso(local_dt),
                    confidence=0.40,
                    flag="ASSUMED_YEAR",
                    interpretation=(
                        f"Syslog timestamp missing year and timezone; {year_source} "
                        f"and assumed source default timezone {default_tz_label}."
                    ),
                    alternatives=[
                        {
                            "ts_utc": _to_utc_iso(prev_dt),
                            "label": f"Previous year ({assumed_year - 1}) in {default_tz_label}",
                        }
                    ],
                )
            except ValueError as exc:
                return _build_result(None, 0.0, "INVALID_TIMESTAMP", f"Invalid syslog timestamp: {exc}")

    # 8. Fallback parser (dateutil) for uncommon textual formats
    try:
        parsed = dateutil_parser.parse(raw_str, dayfirst=True)
        if parsed.tzinfo is None:
            parsed = _apply_tz(parsed, default_tz)
            return _build_result(
                ts_utc=_to_utc_iso(parsed),
                confidence=0.65,
                flag="PARSED_FALLBACK",
                interpretation=f"Parsed via fallback dateutil parser (no timezone found); assumed {default_tz_label}.",
            )
        return _build_result(
            ts_utc=_to_utc_iso(parsed),
            confidence=0.90,
            flag="PARSED_FALLBACK",
            interpretation="Parsed via fallback dateutil parser with embedded timezone.",
        )
    except (ValueError, TypeError, OverflowError):
        return _build_result(
            ts_utc=None,
            confidence=0.0,
            flag="INVALID_TIMESTAMP",
            interpretation=f"Could not parse timestamp '{raw_str}' using any supported format.",
        )
