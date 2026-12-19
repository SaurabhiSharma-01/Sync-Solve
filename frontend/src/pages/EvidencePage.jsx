import React, { useMemo, useState } from "react";
import { Check, FileSpreadsheet, UploadCloud, X } from "lucide-react";
import { TIMEZONE_OPTIONS, casePath, getSourceStyle } from "../constants";
import { SourceBadge } from "../components/Badges";
import { NextStepFooter } from "../components/Layout";
import HelpTip from "../components/HelpTip";

const SOURCE_TYPES = [
  { value: "generic", label: "General log" },
  { value: "badge", label: "Badge access" },
  { value: "firewall", label: "Firewall log" },
  { value: "cctv", label: "Security camera" },
  { value: "syslog", label: "System login log" },
  { value: "phone", label: "Phone records" },
];

export default function EvidencePage({ caseId, sources, events, onUploadFile, onLoadDemo, loadingDemo }) {
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState(null);
  const [sourceType, setSourceType] = useState("generic");
  const [defaultTz, setDefaultTz] = useState("Asia/Kolkata");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [viewingSource, setViewingSource] = useState(null);

  const rawRowsBySource = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      if (!map.has(ev.source_name)) map.set(ev.source_name, []);
      map.get(ev.source_name).push(ev);
    }
    return map;
  }, [events]);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      setUploadError("");
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setUploadError("Please choose or drop a CSV or JSON file first.");
      return;
    }
    setUploading(true);
    setUploadError("");
    try {
      const cleanName = file.name.replace(/\.(csv|json|jsonl|ndjson)$/i, "");
      await onUploadFile(file, sourceType, defaultTz, cleanName);
      setFile(null);
    } catch (err) {
      setUploadError(err.message || "Could not read that file. Please check it is valid CSV or JSON.");
    } finally {
      setUploading(false);
    }
  };

  const viewingRows = viewingSource ? rawRowsBySource.get(viewingSource.name) || [] : [];
  const rawColumns = useMemo(() => {
    const keys = new Set();
    for (const row of viewingRows.slice(0, 50)) {
      Object.keys(row.raw_record || {}).forEach((k) => keys.add(k));
    }
    return Array.from(keys);
  }, [viewingRows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
            Step 2 · Evidence
          </div>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
            Original files in this case
          </h1>
          <p className="mt-1 text-[16px] text-[#534B41]">
            Every row is kept untouched so you can always trace back to the original record.
          </p>
        </div>
        {sources.length === 0 && (
          <button
            type="button"
            onClick={onLoadDemo}
            disabled={loadingDemo}
            className="rounded-xl border border-[#CBB88A] bg-[#E3D3AE] px-5 py-2.5 text-[15px] font-semibold text-[#1F1B16] hover:bg-[#D8C596]"
          >
            {loadingDemo ? "Loading..." : "Load demo files"}
          </button>
        )}
      </div>

      {/* File cards */}
      {sources.length === 0 ? (
        <div className="case-card p-8 text-center">
          <p className="font-serif text-xl font-semibold text-[#1F1B16]">No evidence yet. Add your log files to begin.</p>
          <p className="mt-2 text-[15px] text-[#6B6358]">
            Drop a CSV or JSON file into the box below, or click <strong>Load demo files</strong> to try the 5 sample files.
          </p>
        </div>
      ) : (
        <section aria-label="Imported files" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sources.map((src) => {
            const st = getSourceStyle(src.name);
            const sampleFile = (rawRowsBySource.get(src.name) || [])[0]?.source_file || src.name;
            return (
              <div
                key={src.id}
                className="case-card flex flex-col justify-between p-5"
                style={{ borderLeftWidth: "4px", borderLeftColor: st.color }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <SourceBadge sourceName={src.name} />
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#B7D1BE] bg-[#EEF5F0] px-2 py-0.5 text-[12px] font-semibold text-[#2F6B3F]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Imported
                    </span>
                  </div>
                  <h2 className="mt-3 font-serif text-xl font-semibold text-[#1F1B16] break-all">
                    {sampleFile}
                  </h2>
                  <dl className="mt-3 space-y-1 text-[14px] text-[#534B41]">
                    <div className="flex justify-between">
                      <dt className="text-[#6B6358]">Rows read</dt>
                      <dd className="font-semibold text-[#1F1B16]">{src.event_count}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#6B6358]">Default timezone</dt>
                      <dd className="font-medium text-[#1F1B16]">{src.default_tz}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#6B6358]">Continuous feed</dt>
                      <dd className="font-medium text-[#1F1B16]">{src.continuous ? "Yes" : "No"}</dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  onClick={() => setViewingSource({ ...src, filename: sampleFile })}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#D9D0BF] bg-[#F4EFE6] px-3 py-2 text-[14px] font-semibold text-[#1F1B16] transition hover:bg-[#EAE2D3]"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  View original rows
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Upload area */}
      <section className="case-card p-6">
        <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">Add another log file</h2>
        <p className="mt-1 text-[15px] text-[#6B6358]">
          Supports CSV and JSON logs. Column names like user, username, employee, or src_ip are matched automatically.
        </p>

        <form onSubmit={handleUploadSubmit} className="mt-4 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-xl border-2 border-dashed p-7 text-center transition ${
              dragActive
                ? "border-[#1F1B16] bg-[#EAE2D3]"
                : "border-[#C7BCA6] bg-[#FAF7F2]"
            }`}
          >
            <UploadCloud className="mx-auto h-8 w-8 text-[#6B6358]" aria-hidden="true" />
            <p className="mt-2 text-[16px] font-medium text-[#1F1B16]">
              {file ? `Selected: ${file.name}` : "Drag and drop a CSV or JSON file here"}
            </p>
            <label className="mt-3 inline-block cursor-pointer rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-4 py-2 text-[14px] font-semibold text-[#1F1B16] hover:bg-[#F4EFE6]">
              Choose file from computer
              <input
                type="file"
                accept=".csv,.json,.jsonl,.ndjson"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setUploadError("");
                }}
                className="sr-only"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="upload-source-type" className="mb-1 flex items-center text-[14px] font-semibold text-[#1F1B16]">
                What kind of file is this?
                <HelpTip text="Tells Sync&Solve what kind of system created the file, such as a security camera or badge door reader." />
              </label>
              <select
                id="upload-source-type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                className="w-full rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-2.5 text-[15px] text-[#1F1B16]"
              >
                {SOURCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="upload-default-tz" className="mb-1 flex items-center text-[14px] font-semibold text-[#1F1B16]">
                Default timezone
                <HelpTip text="Used only when a row in the file has no timezone written next to its time." />
              </label>
              <select
                id="upload-default-tz"
                value={defaultTz}
                onChange={(e) => setDefaultTz(e.target.value)}
                className="w-full rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-2.5 text-[15px] text-[#1F1B16]"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {uploadError && (
            <div role="alert" className="rounded-lg border border-[#E3B4B0] bg-[#FDF2F1] px-4 py-2.5 text-[14px] text-[#B3261E]">
              {uploadError}
            </div>
          )}

          <div>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-xl bg-[#1F1B16] px-6 py-2.5 text-[15px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B] disabled:opacity-60"
            >
              {uploading ? "Importing..." : "Import file and convert times"}
            </button>
          </div>
        </form>
      </section>

      {/* Raw rows modal */}
      {viewingSource && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Original rows from ${viewingSource.filename}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B16]/45 p-4"
        >
          <div className="case-card flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#D9D0BF] bg-[#FAF7F2] px-5 py-4">
              <div>
                <div className="text-[12px] font-bold uppercase tracking-wider text-[#6B6358]">
                  Original record table
                </div>
                <h3 className="font-serif text-xl font-bold text-[#1F1B16]">
                  {viewingSource.filename} ({viewingRows.length} rows)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingSource(null)}
                className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-2 text-[#1F1B16] hover:bg-[#F4EFE6]"
                aria-label="Close original rows"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#D9D0BF] bg-[#F4EFE6]">
                    <th className="px-3 py-2 font-semibold text-[#1F1B16] whitespace-nowrap">Row</th>
                    {rawColumns.map((col) => (
                      <th key={col} className="px-3 py-2 font-semibold text-[#1F1B16] whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {viewingRows.map((ev) => (
                    <tr key={ev.id} className="border-b border-[#EAE2D3] hover:bg-[#FAF7F2]">
                      <td className="px-3 py-2 raw-log text-[#6B6358] whitespace-nowrap">
                        {ev.source_row}
                      </td>
                      {rawColumns.map((col) => (
                        <td key={col} className="px-3 py-2 raw-log text-[#1F1B16] align-top">
                          {String(ev.raw_record?.[col] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <NextStepFooter
        to={casePath(caseId, "fix-times")}
        label="Fix the Times"
        description="Check unsure dates and align any device clocks that are off."
      />
    </div>
  );
}
