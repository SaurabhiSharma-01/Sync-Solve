import React, { useEffect, useState } from "react";
import { Clock, RotateCcw, Sparkles } from "lucide-react";
import { getSourceColor } from "../constants";

export default function ClockSkewPanel({
  sources,
  onApplyOffset,
  onSuggestOffset,
  suggestions,
  busySourceId,
}) {
  const [drafts, setDrafts] = useState({});

  // Keep local slider values synced with backend source offsets
  useEffect(() => {
    const next = {};
    sources.forEach((s) => {
      next[s.id] = Number(s.clock_offset_seconds || 0);
    });
    setDrafts(next);
  }, [sources]);

  const handleSliderChange = (sourceId, value) => {
    const num = Number(value);
    setDrafts((prev) => ({ ...prev, [sourceId]: num }));
  };

  const commitOffset = (sourceId, value) => {
    const num = Number(value);
    setDrafts((prev) => ({ ...prev, [sourceId]: num }));
    onApplyOffset(sourceId, num);
  };

  if (sources.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-xs text-slate-500">
        No sources ingested yet.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 space-y-2.5 bg-noir-900">
      <div className="text-[10.5px] text-slate-400 leading-snug">
        Adjust per-source <span className="font-mono text-amber-300">clock_offset_seconds</span> to align skewed system clocks.
        If a clock runs <strong>3 min fast</strong>, set <span className="font-mono text-amber-300">-180s</span>. Timeline &amp; links update live.
      </div>

      {sources.map((src) => {
        const col = getSourceColor(src.name);
        const val = drafts[src.id] !== undefined ? drafts[src.id] : Number(src.clock_offset_seconds || 0);
        const sug = suggestions[src.id];
        const isBusy = busySourceId === src.id;

        return (
          <div
            key={src.id}
            className="rounded-md border border-noir-700 bg-noir-850 p-2.5 transition hover:border-noir-600"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: col.hex }} />
                <span className="text-xs font-semibold text-slate-100 truncate">{src.name}</span>
                <span className="font-mono text-[9.5px] text-slate-500">({src.default_tz})</span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => onSuggestOffset(src.id)}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                  title="Find matching events across sources to suggest clock offset"
                >
                  <Sparkles className="h-3 w-3" />
                  Suggest
                </button>
                {val !== 0 && (
                  <button
                    onClick={() => commitOffset(src.id, 0)}
                    disabled={isBusy}
                    title="Reset offset to 0s"
                    className="rounded border border-noir-600 p-1 text-slate-400 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Slider + Numeric Input */}
            <div className="flex items-center gap-2">
              <input
                type="range"
                min="-600"
                max="600"
                step="10"
                value={val}
                onChange={(e) => handleSliderChange(src.id, e.target.value)}
                onMouseUp={(e) => commitOffset(src.id, e.target.value)}
                onTouchEnd={(e) => commitOffset(src.id, e.target.value)}
                className="h-1.5 flex-1 accent-amber-400 cursor-pointer"
              />
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step="10"
                  value={val}
                  onChange={(e) => handleSliderChange(src.id, e.target.value)}
                  onBlur={(e) => commitOffset(src.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitOffset(src.id, e.currentTarget.value);
                  }}
                  className="w-16 rounded border border-noir-600 bg-noir-900 px-1.5 py-0.5 text-right font-mono text-[11px] text-amber-200 focus:border-amber-400 focus:outline-none"
                />
                <span className="font-mono text-[10px] text-slate-500">s</span>
              </div>
            </div>

            {/* Live offset hint */}
            <div className="mt-1 flex items-center justify-between text-[10px] font-mono">
              <span className={val !== 0 ? "text-amber-300" : "text-slate-500"}>
                <Clock className="inline h-3 w-3 mr-1" />
                {val === 0
                  ? "No skew applied (0s)"
                  : `${val > 0 ? "+" : ""}${val}s (${Math.abs(val / 60).toFixed(1)}m ${val < 0 ? "shifted earlier" : "shifted later"})`}
              </span>
              <span className="text-slate-500">{src.event_count} rows</span>
            </div>

            {/* Auto-suggest result */}
            {sug && (
              <div className="mt-2 rounded border border-amber-500/35 bg-amber-500/10 p-2 text-[10.5px]">
                <p className="text-amber-100 leading-snug">{sug.message}</p>
                {sug.reference_source && (
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] text-amber-300/90">
                      Ref: {sug.reference_source} · {sug.matched_pairs?.length || 0} pairs · conf {Math.round((sug.confidence || 0) * 100)}%
                    </span>
                    <button
                      onClick={() => commitOffset(src.id, sug.suggested_offset_seconds)}
                      disabled={isBusy}
                      className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black hover:bg-amber-400 disabled:opacity-50"
                    >
                      Apply {sug.suggested_offset_seconds > 0 ? "+" : ""}
                      {sug.suggested_offset_seconds}s
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
