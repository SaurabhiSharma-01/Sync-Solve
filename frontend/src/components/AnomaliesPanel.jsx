import React from "react";
import { AlertTriangle, Crosshair, EyeOff, Users } from "lucide-react";
import { formatShortTime } from "../constants";

export default function AnomaliesPanel({ anomalies, displayTz, onJumpToAnomaly }) {
  if (!anomalies || anomalies.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-slate-500">
        <AlertTriangle className="h-5 w-5 mb-1.5 text-slate-600" />
        No gaps or location conflicts detected under current settings.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 space-y-2 bg-noir-900">
      {anomalies.map((anom) => {
        const isGap = anom.type === "LOG_GAP";
        const isHigh = anom.severity === "high";
        return (
          <button
            key={anom.id}
            onClick={() => onJumpToAnomaly(anom)}
            className={`group w-full rounded-md border p-2.5 text-left transition ${
              isHigh
                ? "border-red-500/45 bg-red-500/10 hover:border-red-400 hover:bg-red-500/15"
                : "border-amber-500/40 bg-amber-500/10 hover:border-amber-400 hover:bg-amber-500/15"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {isGap ? (
                  <EyeOff className={`h-3.5 w-3.5 shrink-0 ${isHigh ? "text-red-400" : "text-amber-300"}`} />
                ) : (
                  <Users className="h-3.5 w-3.5 shrink-0 text-red-400" />
                )}
                <span className="text-[11.5px] font-bold text-slate-100">{anom.title}</span>
              </div>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase shrink-0 ${
                  isGap
                    ? "bg-orange-500/20 text-orange-300 border border-orange-500/30"
                    : "bg-red-500/25 text-red-200 border border-red-500/40"
                }`}
              >
                {anom.type === "LOG_GAP" ? "GAP" : "CONFLICT"}
              </span>
            </div>

            <p className="mt-1 text-[10.5px] text-slate-300 leading-snug">{anom.description}</p>

            <div className="mt-1.5 flex items-center justify-between font-mono text-[9.5px] text-slate-400">
              <span>
                {formatShortTime(anom.start_ts, displayTz)} → {formatShortTime(anom.end_ts, displayTz)} ({displayTz === "UTC" ? "UTC" : "local"})
              </span>
              <span className="inline-flex items-center gap-1 text-red-300 opacity-80 group-hover:opacity-100">
                <Crosshair className="h-3 w-3" />
                Jump
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
