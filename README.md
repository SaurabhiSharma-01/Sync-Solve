# Sync&Solve

**Sync the clocks. Solve the case.**

Sync&Solve turns messy logs from different systems into one trustworthy timeline. It converts every timestamp to one clock, tells you how sure it is, lets you fix wrong device clocks, and shows how the evidence connects.

> **Sample data only:** All bundled datasets are fictional records from a simulated evening server room incident (`rahul.k`, `priya.s`, `vikram.m`). No real personal data is used.

---

## Pages (7-step case file flow)

1. **Case Summary** — plain-English overview generated from the loaded files, 4 headline numbers, top 3 things to look at, and a **Load demo case** button.
2. **Evidence** — one card per imported file with a table viewer for original rows, plus a drag-and-drop uploader for CSV or JSON files.
3. **Fix the Times** — full table comparing what the file says vs. what was understood and how sure we are (`High`, `Fairly sure`, `Unsure`), one-click resolution buttons for dates that could mean two things (e.g. `4 March` / `3 April`), and **Device clocks** with `-/+` seconds steppers, **Suggest a fix**, and a live before/after 3-event preview.
4. **Timeline** — clean vertical list grouped by hour (default) with inline original record expansion, plus a horizontal `vis-timeline` chart view fitted to the full incident.
5. **Connections** — warm desk pinboard starting in **Story** mode (numbered key pins joined by red string + 5 key hub pins, under 25 pins total). Click any pin to fade unrelated items and read the plain-language connection reason.
6. **Red Flags** — up to 5 high-signal findings (missing logs in continuous feeds and impossible movements between separate buildings), each linking straight to the timeline.
7. **Report** — printable **Sync&Solve · Case file** preview with **Download PDF** and **Download HTML** buttons.

---

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Heterogeneous Log Files (CSV / JSON)"]
        S1["badge_access.csv"]
        S2["firewall.json"]
        S3["cctv_events.csv"]
        S4["auth_syslog.csv"]
        S5["phone_records.json"]
    end

    subgraph Backend["FastAPI Backend (sync-and-solve)"]
        P["Parsers + field_mapping.py"]
        N["normalizer.py"]
        E["extractor.py"]
        DB["SQLite (db.py)"]
        C["correlator.py"]
        R["report.py (HTML & PDF)"]
    end

    subgraph Frontend["React + Vite + Tailwind (sync-and-solve)"]
        Pages["7-Step Case File Pages"]
        TL["vis-timeline (chart view)"]
        CB["Cytoscape.js (Connections board)"]
    end

    Sources --> P --> N --> E --> DB
    DB --> C --> DB
    DB --> R
    DB <-->|"REST JSON API"| Pages
    Pages --> TL
    Pages --> CB
```

---

## Run Locally (Git Bash)

### 1. Backend

```bash
cd "c:/Users/Saurabhi/OneDrive/Desktop/Sync&Solve/backend"
python -m venv .venv
source .venv/Scripts/activate
pip install -r requirements.txt
pytest
uvicorn main:app --reload
```

API runs at `http://127.0.0.1:8000` (interactive docs at `http://127.0.0.1:8000/docs`).

### 2. Frontend

```bash
cd "c:/Users/Saurabhi/OneDrive/Desktop/Sync&Solve/frontend"
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Demo Walkthrough (~3 minutes)

1. Open **Case Summary** and click **Load demo case**. Read the plain-English summary and notice the top 3 items to review.
2. Open **Evidence** and click **View original rows** on any file to verify every raw row is preserved untouched.
3. Open **Fix the Times**:
   - Click **Needs attention** to inspect the dates that could mean two things (`03/04/2026 21:58`) and pick the right date directly.
   - Under **Device clocks**, click **Suggest a fix** on **Security camera** — it detects the clock runs about 3 minutes ahead and offers **Apply -180s** with a live before/after order preview.
4. Open **Timeline** to read the chronological hour-by-hour list, expand any row for its original record, and toggle **Chart view** for the full-range horizontal timeline.
5. Open **Connections** in **Story** mode, click a numbered pin or hub to fade everything else, and inspect why it connects.
6. Open **Red Flags** to jump straight to missing logs and impossible movements.
7. Open **Report** and click **Download PDF** or **Download HTML**.

---

## Key API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/cases` | List cases sorted by `last_opened_at` desc (with `event_count` and `status`) |
| `POST` | `/cases` | Create a new empty case |
| `PATCH` | `/cases/{id}` | Rename a case, save `last_page`, timezone choice, or filters |
| `POST` | `/cases/{id}/duplicate` | Copy a case and all its files, events, and links |
| `DELETE` | `/cases/{id}` | Soft-delete a case (10-second Undo window, then purged) |
| `POST` | `/cases/{id}/restore` | Restore a recently deleted case |
| `POST` | `/cases/{id}/upload` | Ingest CSV or JSON log files into one case |
| `POST` | `/cases/{id}/demo/load` | Reset and load the 5 fictional sample files into a case |
| `GET` | `/cases/{id}/sources` | List sources, row counts, continuous flag, and clock offsets |
| `POST` | `/cases/{id}/sources/{sid}/offset` | Adjust a device clock and recompute links and red flags |
| `GET` | `/cases/{id}/sources/{sid}/suggest-offset` | Suggest a device clock fix from matching moments |
| `POST` | `/cases/{id}/events/{eid}/resolve-date` | Save the reviewer's chosen date for an ambiguous timestamp |
| `GET` | `/cases/{id}/events` | List events for a case with optional filters |
| `GET` | `/cases/{id}/graph` | Fetch nodes and connection edges for a case |
| `GET` | `/cases/{id}/anomalies` | Detect missing logs and impossible movements for a case |
| `GET` | `/cases/{id}/report?format=html\|pdf&tz=Asia/Kolkata` | Export the **Sync&Solve · Case file** report (marks status `report_ready`) |
