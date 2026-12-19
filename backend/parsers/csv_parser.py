"""CSV forensic log parser using pandas with exact row-number preservation."""

from __future__ import annotations

import io
import math
from typing import Any

import pandas as pd

from parsers.field_mapping import map_record


def _clean_value(val: Any) -> Any:
    """Convert pandas/numpy scalars and NaN into JSON-serializable Python values."""
    if val is None:
        return None
    if isinstance(val, float) and math.isnan(val):
        return None
    if hasattr(val, "item"):
        try:
            return val.item()
        except Exception:
            pass
    return val


def parse_csv_bytes(content: bytes, source_type: str = "csv") -> list[dict[str, Any]]:
    """
    Parse CSV content into standardized records with 1-based data row numbers
    (matching the CSV file line minus the header row: row 1 is first data record).
    """
    text = content.decode("utf-8-sig", errors="replace")
    df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False)
    records: list[dict[str, Any]] = []

    for idx, row in df.iterrows():
        raw_dict = {str(col).strip(): _clean_value(row[col]) for col in df.columns}
        # Skip completely empty lines
        if not any(str(v).strip() for v in raw_dict.values() if v is not None):
            continue
        mapped = map_record(raw_dict, source_type=source_type)
        # Store CSV file row number (header = row 1, first data row = row 2)
        mapped["source_row"] = int(idx) + 2
        records.append(mapped)

    return records
