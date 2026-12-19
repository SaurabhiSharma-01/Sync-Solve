import React, { useState } from "react";
import {
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  RotateCcw,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { TIMEZONE_OPTIONS } from "../constants";

export default function TopBar({
  sources,
  entities,
  filters,
  onFiltersChange,
  displayTz,
  onDisplayTzChange,
  onLoadDemo,
  onOpenUpload,
  onReset,
  onExport,
  loading,
  stats,
}) {
  const [showExport, setShowExport] = useState(false);

  const toggleUtc = () => {
    onDisplayTzChange(displayTz === "UTC" ? "Asia/Kolkata" : "UTC");
  };

  return (
    <header className="flex flex-col border-b border-noir-700 bg-noir-900/95 backdrop-blur z-20 shrink-0">
      {/* Row 1: Brand + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-red-400 shadow-inner">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-wide text-slate-100 flex items-center gap-2">
              DIGITAL CRIME TIMELINE RECONSTRUCTOR
              <span className="hidden sm:inline rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-red-300">
                Forensic Suite
              </span>
            </h1>
            <p className="text-[11px] text-slate-400">
              A timeline you can trust — confidence-scored timestamps, live clock-skew alignment &amp; explainable evidence links
            </p>
          </div>
        </div>

        {/* KPI Pills */}
        <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono">
          <span className="rounded border border-noir-700 bg-noir-850 px-2 py-1 text-slate-300">
            <strong className="text-white">{stats.events}</strong> events
          </span>
          <span className="rounded border border-noir-700 bg-noir-850 px-2 py-1 text-slate-300">
            <strong className="text-red-400">{stats.links}</strong> links
          </span>
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-300">
            <strong>{stats.ambiguous}</strong> ambiguous
          </span>
          <span className="rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-red-300">
            <strong>{stats.anomalies}</strong> anomalies
          </span>
        </div>

        {/* Primary Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={onLoadDemo}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-500/50 bg-red-600/90 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-50"
          >
            <Database className="h-3.5 w-3.5" />
            {loading ? "Loading…" : "Load Demo Data"}
          </button>

          <button
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 rounded-md border border-noir-600 bg-noir-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-noir-700"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Log
          </button>

          {/* Report Export Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowExport((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-noir-600 bg-noir-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-noir-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            {showExport && (
              <div
                onMouseLeave={() => setShowExport(false)}
                className="absolute right-0 mt-1.5 w-40 rounded-md border border-noir-600 bg-noir-850 p-1 shadow-2xl z-50"
              >
                <button
                  onClick={() => {
                    onExport("html");
                    setShowExport(false);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-noir-700"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-sky-400" />
                  HTML Report
                </button>
                <button
                  onClick={() => {
                    onExport("pdf");
                    setShowExport(false);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-noir-700"
                >
                  <Download className="h-3.5 w-3.5 text-red-400" />
                  PDF Report
                </button>
              </div>
            )}
          </div>

          <button
            onClick={onReset}
            title="Clear database"
            className="inline-flex items-center justify-center rounded-md border border-noir-700 bg-noir-850 p-1.5 text-slate-400 transition hover:border-red-500/40 hover:text-red-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Filters + Timezone Controls */}
      <div className="flex flex-wrap items-center gap-3 border-t border-noir-700/80 bg-noir-850/90 px-4 py-1.5 text-[11px]">
        <div className="flex items-center gap-1.5 text-slate-400 font-medium">
          <Filter className="h-3.5 w-3.5" />
          Filters
        </div>

        {/* Source filter */}
        <select
          value={filters.source}
          onChange={(e) => onFiltersChange({ ...filters, source: e.target.value })}
          className="rounded border border-noir-600 bg-noir-900 px-2 py-1 text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="">All Sources ({sources.length})</option>
          {sources.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name} ({s.event_count})
            </option>
          ))}
        </select>

        {/* Entity filter */}
        <select
          value={filters.entity}
          onChange={(e) => onFiltersChange({ ...filters, entity: e.target.value })}
          className="rounded border border-noir-600 bg-noir-900 px-2 py-1 text-slate-200 focus:border-sky-500 focus:outline-none max-w-[190px]"
        >
          <option value="">All Entities</option>
          {entities.slice(0, 40).map((en) => (
            <option key={`${en.type}:${en.value}`} value={`${en.type}:${en.value}`}>
              {en.type}: {en.value} ({en.event_count})
            </option>
          ))}
        </select>

        {/* Time range preset / manual inputs */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">From</span>
          <input
            type="text"
            placeholder="2026-03-14T16:00Z"
            value={filters.from}
            onChange={(e) => onFiltersChange({ ...filters, from: e.target.value })}
            className="w-36 rounded border border-noir-600 bg-noir-900 px-2 py-1 font-mono text-[10px] text-slate-200 placeholder-slate-600 focus:border-sky-500 focus:outline-none"
          />
          <span className="text-slate-500">To</span>
          <input
            type="text"
            placeholder="2026-03-14T18:00Z"
            value={filters.to}
            onChange={(e) => onFiltersChange({ ...filters, to: e.target.value })}
            className="w-36 rounded border border-noir-600 bg-noir-900 px-2 py-1 font-mono text-[10px] text-slate-200 placeholder-slate-600 focus:border-sky-500 focus:outline-none"
          />
        </div>

        {/* Min confidence slider */}
        <div className="flex items-center gap-2">
          <span className="text-slate-400">
            Min Conf: <strong className="font-mono text-slate-200">{Math.round((filters.min_confidence || 0) * 100)}%</strong>
          </span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={filters.min_confidence || 0}
            onChange={(e) => onFiltersChange({ ...filters, min_confidence: parseFloat(e.target.value) })}
            className="h-1.5 w-20 accent-sky-400 cursor-pointer"
          />
        </div>

        {(filters.source || filters.entity || filters.from || filters.to || filters.min_confidence > 0) && (
          <button
            onClick={() => onFiltersChange({ source: "", entity: "", from: "", to: "", min_confidence: 0 })}
            className="rounded px-2 py-0.5 text-[10px] font-medium text-sky-400 hover:bg-sky-500/10"
          >
            Clear
          </button>
        )}

        {/* Right: Display Timezone + UTC quick toggle */}
        <div className="ml-auto flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-slate-400" />
          <select
            value={displayTz}
            onChange={(e) => onDisplayTzChange(e.target.value)}
            className="rounded border border-noir-600 bg-noir-900 px-2 py-1 text-slate-200 focus:border-sky-500 focus:outline-none"
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
          <button
            onClick={toggleUtc}
            className={`rounded border px-2 py-1 font-mono text-[10px] font-bold transition ${
              displayTz === "UTC"
                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                : "border-noir-600 bg-noir-900 text-slate-400 hover:text-slate-200"
            }`}
          >
            {displayTz === "UTC" ? "UTC ON" : "UTC"}
          </button>
        </div>
      </div>
    </header>
  );
}
