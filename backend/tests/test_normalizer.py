"""Unit tests for forensic timestamp normalizer covering all formats and flags."""

from datetime import date
import pytest

from normalizer import extract_context_dates, normalize


def test_iso_with_z():
    res = normalize("2026-03-14T16:41:09Z", "UTC")
    assert res["ts_utc"] == "2026-03-14T16:41:09+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "OK"


def test_iso_with_positive_offset_ist():
    res = normalize("2026-03-14T22:08:11+05:30", "UTC")
    assert res["ts_utc"] == "2026-03-14T16:38:11+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "OK"


def test_iso_without_tz_assumes_source_tz():
    res = normalize("2026-03-14 21:58:00", "Asia/Kolkata")
    assert res["ts_utc"] == "2026-03-14T16:28:00+00:00"
    assert 0.65 <= res["confidence"] <= 0.75
    assert res["flag"] == "ASSUMED_TIMEZONE"
    assert len(res["alternatives"]) == 1
    assert res["alternatives"][0]["ts_utc"] == "2026-03-14T21:58:00+00:00"


def test_dd_mm_yyyy_12h_ist():
    res = normalize("14/03/2026 10:05 PM", "Asia/Kolkata")
    assert res["ts_utc"] == "2026-03-14T16:35:00+00:00"
    assert res["flag"] == "ASSUMED_TIMEZONE"
    assert res["confidence"] == pytest.approx(0.70, abs=0.05)


def test_dd_mm_yyyy_24h():
    res = normalize("14/03/2026 22:05:11", "Asia/Kolkata")
    assert res["ts_utc"] == "2026-03-14T16:35:11+00:00"
    assert "dd/mm/yyyy" in res["interpretation"]


def test_mm_dd_yyyy_unambiguous():
    res = normalize("03/14/2026 21:58", "Asia/Kolkata")
    assert res["ts_utc"] == "2026-03-14T16:28:00+00:00"
    assert "mm/dd/yyyy" in res["interpretation"]
    assert res["flag"] == "ASSUMED_TIMEZONE"


def test_ambiguous_date_unresolved_keeps_both_candidates():
    res = normalize("03/04/2026 21:58", "Asia/Kolkata")
    assert res["flag"] == "AMBIGUOUS_DATE"
    assert res["confidence"] == pytest.approx(0.50, abs=0.05)
    alt_ts = [a["ts_utc"] for a in res["alternatives"]]
    # 03 April 2026 21:58 IST = 16:28 UTC
    assert "2026-04-03T16:28:00+00:00" in alt_ts
    # 04 March 2026 21:58 IST = 16:28 UTC
    assert "2026-03-04T16:28:00+00:00" in alt_ts


def test_ambiguous_date_resolved_by_context():
    ctx = [date(2026, 3, 14), date(2026, 3, 14), date(2026, 3, 14)]
    # 12/03/2026 is either 12 Mar 2026 (2d away) or 03 Dec 2026 (264d away)
    res = normalize("12/03/2026 21:58", "Asia/Kolkata", context_dates=ctx)
    assert res["flag"] == "AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT"
    assert res["ts_utc"] == "2026-03-12T16:28:00+00:00"
    assert len(res["alternatives"]) == 1
    assert res["alternatives"][0]["ts_utc"] == "2026-12-03T16:28:00+00:00"


def test_syslog_without_year():
    res = normalize("Mar 14 22:07:31", "Asia/Kolkata", reference_year=2026)
    assert res["ts_utc"] == "2026-03-14T16:37:31+00:00"
    assert res["flag"] == "ASSUMED_YEAR"
    assert res["confidence"] == pytest.approx(0.40, abs=0.05)
    assert "2026" in res["interpretation"]


def test_epoch_seconds():
    res = normalize(1773506280, "UTC")
    assert res["ts_utc"] == "2026-03-14T16:38:00+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "OK"


def test_epoch_milliseconds():
    res = normalize("1773506400000", "UTC")
    assert res["ts_utc"] == "2026-03-14T16:40:00+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "EPOCH_MS"


def test_verbose_day_month_year_with_tz_abbrev():
    res = normalize("14 Mar 2026 22:05:11 IST", "UTC")
    assert res["ts_utc"] == "2026-03-14T16:35:11+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "OK"


def test_rfc2822():
    res = normalize("Sat, 14 Mar 2026 22:21:40 +0530", "UTC")
    assert res["ts_utc"] == "2026-03-14T16:51:40+00:00"
    assert res["confidence"] >= 0.95
    assert res["flag"] == "OK"


def test_invalid_timestamp():
    res = normalize("not-a-real-date", "UTC")
    assert res["ts_utc"] is None
    assert res["confidence"] == 0.0
    assert res["flag"] == "INVALID_TIMESTAMP"


def test_extract_context_dates_infers_year():
    dates, ref_year = extract_context_dates(
        ["2026-03-14T16:35:00Z", "14/03/2026 10:05 PM", "03/04/2026 21:58", "Mar 14 22:07:31"],
        source_default_tz="Asia/Kolkata",
    )
    assert ref_year == 2026
    assert date(2026, 3, 14) in dates
