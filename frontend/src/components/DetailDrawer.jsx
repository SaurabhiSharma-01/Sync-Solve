import React from "react";
import { AlertTriangle, ArrowRight, FileCode2, Link2, MapPin, ShieldCheck, X } from "lucide-react";
import { confidenceBadge, formatTimestamp, getSourceColor } from "../constants";

export default function DetailDrawer({ event, loading, displayTz, onClose, onJumpToEvent }) {
  if (!event && !loading) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-xs text-slate-500">
        Click any event on the Timeline or any evidence card on the Crime-Board to inspect its raw record, timestamp confidence, and provenance.
      </div>
    );
  }

  if (loading && !event) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-slate-400">
        Loading forensic provenance…
      </div>
    );
  }

  const col = getSourceColor(event.source_name);
  const badge = confidenceBadge(event.confidence);
  const isAmbiguous = event.flag === "AMBIGUOUS_DATE" || event.flag === "AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-noir-900">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-noir-700 bg-noir-850 px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: col.hex }} />
          <span className="font-mono text-xs font-bold text-slate-100 truncate">
            Event #{event.id} · {event.source_name}
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 shrink-0">
            <FileCode2 className="h-3 w-3" />
            {event.source_file}: row {event.source_row}
          </span>
          {isAmbiguous && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
              <AlertTriangle className="h-3 w-3" />
              {event.flag}
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-noir-700 hover:text-white"
          title="Close detail"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Body Grid */}
      <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12">
        {/* Column 1: Timestamp Normalization Chain & Confidence */}
        <div className="flex flex-col gap-2 lg:col-span-5">
          <p className="text-xs font-medium text-slate-100 leading-snug">{event.description}</p>

          {/* Raw -> UTC -> Local Display */}
          <div className="rounded-md border border-noir-700 bg-noir-850 p-2.5 font-mono text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-300">
              <span className="rounded bg-noir-700 px-1.5 py-0.5 text-[10px] text-amber-200" title="Raw timestamp from source log">
                RAW: {event.raw_timestamp}
              </span>
              <ArrowRight className="h-3 w-3 text-slate-500 shrink-0" />
              <span className="rounded bg-noir-700 px-1.5 py-0.5 text-[10px] text-sky-300" title="Normalized UTC">
                UTC: {formatTimestamp(event.ts_utc_adjusted, "UTC")}
              </span>
              <ArrowRight className="h-3 w-3 text-slate-500 shrink-0" />
              <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] text-emerald-300">
                {displayTz === "UTC" ? "UTC" : "IST/Local"}: {formatTimestamp(event.ts_utc_adjusted, displayTz)}
              </span>
            </div>
            {event.clock_offset_seconds !== 0 && event.ts_utc_original !== event.ts_utc_adjusted && (
              <div className="mt-1.5 text-[10px] text-amber-300">
                Clock skew applied: <strong>{event.clock_offset_seconds > 0 ? "+" : ""}{event.clock_offset_seconds}s</strong>{" "}
                (original UTC: {formatTimestamp(event.ts_utc_original, "UTC")})
              </div>
            )}
          </div>

          {/* Confidence Bar + Explanation */}
          <div className="rounded-md border border-noir-700 bg-noir-850 p-2.5">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Timestamp Confidence
              </span>
              <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${badge.color}`}>
                {Math.round(event.confidence * 100)}% · {event.flag}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-noir-700">
              <div
                className={`h-full transition-all duration-300 ${badge.bar}`}
                style={{ width: `${Math.round(event.confidence * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-300 leading-relaxed">{event.interpretation}</p>
          </div>

          {/* Alternatives (for ambiguous or assumed timestamps) */}
          {event.alternatives && event.alternatives.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-[10.5px]">
              <div className="font-bold text-amber-300 mb-1 flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                Candidate Interpretations (never silently guessed)
              </div>
              <ul className="space-y-1 font-mono text-amber-100/90">
                {event.alternatives.map((alt, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2">
                    <span>{alt.label || "Alternative"}</span>
                    <span className="text-amber-300 shrink-0">{formatTimestamp(alt.ts_utc, displayTz)} ({displayTz})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Column 2: Entities + Correlated Links */}
        <div className="flex flex-col gap-2 lg:col-span-3">
          <div className="rounded-md border border-noir-700 bg-noir-850 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
              <MapPin className="h-3 w-3" /> Extracted Entities
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(event.entities || []).length === 0 ? (
                <span className="text-[10px] text-slate-500">None extracted</span>
              ) : (
                event.entities.map((en, idx) => (
                  <span
                    key={idx}
                    className="rounded border border-noir-600 bg-noir-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
                  >
                    <span className="text-slate-500">{en.type}:</span> {en.value}
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="rounded-md border border-noir-700 bg-noir-850 p-2.5 flex-1 min-h-0 overflow-y-auto">
            <div className="text-[10px] font-bold uppercase tracking-wider text-red-300 mb-1.5 flex items-center gap-1">
              <Link2 className="h-3 w-3" /> Correlated Links ({event.links?.length || 0})
            </div>
            {(event.links || []).length === 0 ? (
              <span className="text-[10px] text-slate-500">No linked events inside current window.</span>
            ) : (
              <ul className="space-y-1.5">
                {event.links.map((lk) => (
                  <li key={lk.id}>
                    <button
                      onClick={() => onJumpToEvent(lk.other_event_id)}
                      className="w-full rounded border border-noir-700 bg-noir-900/80 px-2 py-1 text-left transition hover:border-red-500/60 hover:bg-red-500/10"
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-mono font-semibold text-red-300">{lk.reason}</span>
                        <span className="font-mono text-slate-500">{Math.round(lk.strength * 100)}%</span>
                      </div>
                      <div className="truncate text-[10px] text-slate-400">
                        #{lk.other_event_id} [{lk.other_source}] {lk.other_description}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Column 3: Original Raw Record (Chain of Custody) */}
        <div className="flex flex-col lg:col-span-4">
          <div className="flex h-full flex-col rounded-md border border-noir-700 bg-noir-950 p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Original Raw Record</span>
              <span className="font-mono text-sky-400">
                {event.source_file} : row {event.source_row}
              </span>
            </div>
            <pre className="flex-1 overflow-auto rounded bg-black/50 p-2 font-mono text-[10.5px] leading-relaxed text-emerald-300">
              {JSON.stringify(event.raw_record, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
