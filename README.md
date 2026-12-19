# Digital Crime Timeline Reconstructor

**"A timeline you can trust."**

Forensic investigators routinely ingest CSV and JSON logs from incompatible systems—different timestamp formats, missing timezones, stripped years, drifted clocks, and inconsistent field names. Most tools silently guess and sort timestamps. **Digital Crime Timeline Reconstructor** does the opposite:

1. **Timestamp Confidence & Ambiguity Tracking** — every normalized event gets a confidence score (`0–1`), a transparent flag (`OK`, `EPOCH_MS`, `ASSUMED_TIMEZONE`, `ASSUMED_YEAR`, `AMBIGUOUS_DATE`, `AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT`), a human-readable parsing explanation, and preserved candidate alternatives.
2. **Live Per-Source Clock Skew Correction** — adjust any source's `clock_offset_seconds` with a slider (or one-click **Suggest** matching simultaneous events across sources) and watch the timeline reorder and links recompute live.
3. **Interactive Crime-Board Synced with Timeline** — a dark pinboard graph (Cytoscape.js) linked by explainable red strings (`same IP 10.0.0.5`, `same location server_room within 1.0m`), synchronized bidirectionally with `vis-timeline`, plus full chain-of-custody links back to `source_file: row N` and the original raw record.

> **Mock data only:** All bundled datasets are fictional forensic logs created for the 2026-03-14 evening server-room incident (`rahul.k`, `priya.s`, `vikram.m`). No real personal data is used.

---

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Heterogeneous Log Sources (CSV / JSON)"]
        S1["badge_access.csv (dd/mm/yyyy 12h IST)"]
        S2["firewall.json (ISO-8601 +00:00 / Z)"]
        S3["cctv_events.csv (epoch s & ms, +180s fast)"]
        S4["auth_syslog.csv (no year, no tz)"]
        S5["phone_records.json (ambiguous dd/mm vs mm/dd)"]
    end

    subgraph Backend["FastAPI Backend (Python 3.11)"]
        P["Parsers + field_mapping.py"]
        N["normalizer.py (confidence + flags + alternatives)"]
        E["extractor.py (field mapping + regex)"]
        DB["SQLite (db.py)"]
        C["correlator.py (links + skew suggest + anomalies)"]
        R["report.py (HTML & PDF export)"]
    end

    subgraph Frontend["React + Vite + Tailwind UI"]
        T["vis-timeline (sharp points vs fuzzy bands)"]
        CB["Cytoscape.js Crime-Board (red strings)"]
        D["Event Detail & Raw Provenance Drawer"]
        CS["Clock Skew Slider & Auto-Suggest"]
        AN["Anomalies Panel (gaps & conflicts)"]
    end

    Sources --> P --> N --> E --> DB
    DB --> C --> DB
    DB --> R
    DB <-->|"REST JSON API"| T
    DB <-->|"REST JSON API"| CB
    DB <--> D
    CS -->|"POST /sources/{id}/offset"| C
    AN -->|"GET /anomalies"| T
```

---

## Folder Structure

```text
Sync&Solve/
├── backend/
│   ├── main.py                 # FastAPI routes (CORS enabled)
│   ├── db.py                   # SQLite schema & helpers
│   ├── normalizer.py           # Timestamp parsing, confidence & ambiguity tracking
│   ├── extractor.py            # Entity extraction (ip, person, device, location)
│   ├── correlator.py           # Explainable links, offset suggestion, anomaly detector
│   ├── report.py               # Audit-ready HTML & PDF export
│   ├── requirements.txt
│   ├── pytest.ini
│   ├── parsers/
│   │   ├── field_mapping.py    # Alias mapping -> standard event schema
│   │   ├── csv_parser.py       # Pandas CSV reader preserving file row numbers
│   │   └── json_parser.py      # JSON / envelope / JSONL reader
│   ├── sample_data/            # 5 fictional messy forensic logs (16-20 rows each)
│   │   ├── badge_access.csv
│   │   ├── firewall.json
│   │   ├── cctv_events.csv
│   │   ├── auth_syslog.csv
│   │   └── phone_records.json
│   └── tests/
│       ├── test_normalizer.py  # Format & flag unit tests
│       └── test_pipeline.py    # End-to-end API integration test
└── frontend/
    ├── package.json
    ├── vite.config.js
    ├── index.html
    └── src/
        ├── App.jsx
        ├── api.js
        ├── constants.js
        ├── index.css
        └── components/
            ├── TopBar.jsx
            ├── TimelinePanel.jsx
            ├── CrimeBoard.jsx
            ├── DetailDrawer.jsx
            ├── ClockSkewPanel.jsx
            ├── AnomaliesPanel.jsx
            └── UploadModal.jsx
```

---

## Setup & Run (One Command Each)

### 1. Backend (Python 3.11+)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pytest
uvicorn main:app --reload
```

API runs at `http://127.0.0.1:8000` (interactive docs at `http://127.0.0.1:8000/docs`).

### 2. Frontend (Node.js 18+)

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (default `http://localhost:5173`).

---

## Hackathon Demo Script (~3 minutes)

1. **Load messy evidence**
   - Click **Load Demo Data** in the top bar.
   - Five heterogeneous logs load simultaneously into one chronology (`91` events across badge, firewall, CCTV, syslog, and phone records).
   - Point out the color-coded source lanes on the left and the red-string pinboard on the right.

2. **Show timestamp trust & ambiguity (never silently guess)**
   - Click a **`phone_records`** event marked with **`⚠`** (e.g., `03/04/2026 21:58`).
   - In the **Event Detail & Provenance** tab:
     - Confidence shows **`50% · AMBIGUOUS_DATE`**.
     - Both candidate UTC interpretations (**03 Apr 2026** and **04 Mar 2026**) are explicitly displayed.
     - Raw JSON record shows exact chain-of-custody badge: `phone_records.json: row 3`.
   - Click an **`auth_syslog`** event (`Mar 14 22:07:31`) — rendered as a **translucent fuzzy band** with **`40% · ASSUMED_YEAR`**, clearly documenting that year `2026` and timezone `Asia/Kolkata` were inferred.

3. **Fix the drifted CCTV clock live**
   - Open the **Clock Skew Correction** tab.
   - Click **Suggest** on **`cctv_events`**. The backend matches simultaneous `(person, location)` pairs against `badge_access` and detects that the CCTV clock runs **~180s (3 minutes) fast**.
   - Click **Apply -180s** (or drag the slider). Watch the orange CCTV timeline markers **shift smoothly** into alignment with badge swipes and recompute correlation links in real time.

4. **Investigate anomalies (tampering & alibi conflict)**
   - Open the **Anomalies** tab.
   - Click the **`LOG_GAP`** anomaly (`14.0m gap in cctv_events`) — the timeline jumps straight to the red blackout zone covering `22:13–22:27 IST`, matching the exact `SIGSTOP` and data exfiltration window.
   - Click the **`LOCATION_CONFLICT`** anomaly (`rahul.k` in `server_room` & `parking_gate` 20s apart) — shows the conflicting phone tower ping versus active server-room session.

5. **Crime-Board & Bidirectional Sync + Report Export**
   - Click any red-string connected node on the **Crime-Board** (e.g., `same IP 10.0.0.5` or `same device LAPTOP-77`) and show the timeline highlighting the matching event.
   - Toggle **UTC / IST** in the top bar.
   - Click **Export → HTML Report** or **PDF Report** for an audit-ready chronology containing raw values, normalized timestamps, confidence scores, and `source_file: row N`.

---

## Key API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/upload` | Ingest CSV/JSON (`file`, `source_type`, `default_timezone`) |
| `POST` | `/demo/load` | Reset & load the 5 mock incident logs |
| `GET` | `/sources` | List sources with `clock_offset_seconds` and row counts |
| `POST` | `/sources/{id}/offset` | Set clock offset, recompute `ts_utc_adjusted`, re-run correlation |
| `GET` | `/sources/{id}/suggest-offset` | Suggest offset using matched cross-source event pairs |
| `POST` | `/correlate` | Re-run correlation with configurable `window_minutes` |
| `GET` | `/events` | Filter by `source`, `entity`, `from`, `to`, `min_confidence` |
| `GET` | `/events/{id}` | Full event detail including `raw_record`, alternatives & links |
| `GET` | `/graph` | Cytoscape nodes + red-string edges matching active filters |
| `GET` | `/anomalies` | Detect `LOG_GAP` and `LOCATION_CONFLICT` anomalies |
| `GET` | `/report?format=html\|pdf&tz=Asia/Kolkata` | Export printable HTML or PDF forensic report |
