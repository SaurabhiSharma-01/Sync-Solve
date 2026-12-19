import React, { useState } from "react";
import { Upload, X } from "lucide-react";
import { TIMEZONE_OPTIONS } from "../constants";

const SOURCE_TYPES = ["generic", "badge", "firewall", "cctv", "syslog", "phone", "endpoint"];

export default function UploadModal({ open, onClose, onUpload }) {
  const [file, setFile] = useState(null);
  const [sourceName, setSourceName] = useState("");
  const [sourceType, setSourceType] = useState("generic");
  const [defaultTz, setDefaultTz] = useState("Asia/Kolkata");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const handleFileChange = (f) => {
    setFile(f);
    setError("");
    if (f && !sourceName) {
      setSourceName(f.name.replace(/\.(csv|json|jsonl|ndjson)$/i, ""));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError("Please select a CSV or JSON log file.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      await onUpload(file, sourceType, defaultTz, sourceName.trim());
      setFile(null);
      setSourceName("");
      onClose();
    } catch (err) {
      setError(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-lg border border-noir-600 bg-noir-850 shadow-2xl">
        <div className="flex items-center justify-between border-b border-noir-700 px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <Upload className="h-4 w-4 text-sky-400" />
            Ingest Forensic Log (CSV / JSON)
          </h3>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-noir-700 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4 text-xs">
          <div>
            <label className="block mb-1 font-medium text-slate-300">Log File (.csv, .json, .jsonl)</label>
            <input
              type="file"
              accept=".csv,.json,.jsonl,.ndjson"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              className="w-full rounded border border-noir-600 bg-noir-900 p-2 text-slate-200 file:mr-3 file:rounded file:border-0 file:bg-sky-600 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-sky-500"
            />
          </div>

          <div>
            <label className="block mb-1 font-medium text-slate-300">Source Name</label>
            <input
              type="text"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="e.g. proxy_logs"
              className="w-full rounded border border-noir-600 bg-noir-900 px-2.5 py-1.5 text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-medium text-slate-300">Source Type</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                className="w-full rounded border border-noir-600 bg-noir-900 px-2 py-1.5 text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {SOURCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block mb-1 font-medium text-slate-300">Default Timezone</label>
              <select
                value={defaultTz}
                onChange={(e) => setDefaultTz(e.target.value)}
                className="w-full rounded border border-noir-600 bg-noir-900 px-2 py-1.5 text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="rounded border border-red-500/40 bg-red-500/15 px-3 py-2 text-[11px] text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-noir-600 px-3 py-1.5 text-slate-300 hover:bg-noir-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {uploading ? "Ingesting…" : "Upload & Normalize"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
