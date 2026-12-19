import React from "react";
import { getSourceStyle, getSureness } from "../constants";

export function SourceBadge({ sourceName }) {
  const st = getSourceStyle(sourceName);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[13px] font-medium whitespace-nowrap"
      style={{
        backgroundColor: st.bg,
        borderColor: st.border,
        color: st.color,
      }}
    >
      <span
        className="h-2 w-2 rounded-full shrink-0"
        style={{ backgroundColor: st.color }}
        aria-hidden="true"
      />
      <span>{st.label}</span>
    </span>
  );
}

export function SurenessPill({ confidence, flag }) {
  const info = getSureness(confidence, flag);
  return (
    <span
      title={info.tooltip}
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold whitespace-nowrap cursor-help"
      style={{
        backgroundColor: info.bg,
        borderColor: info.border,
        color: info.color,
      }}
    >
      <span
        className="h-2 w-2 rounded-full shrink-0"
        style={{ backgroundColor: info.color }}
        aria-hidden="true"
      />
      <span>{info.label}</span>
    </span>
  );
}

export function StampBadge({ tone = "alert", children }) {
  const color = tone === "ok" ? "#2F6B3F" : tone === "warn" ? "#8A5A0F" : "#B3261E";
  return (
    <span
      className="stamp-badge"
      style={{
        borderColor: color,
        color,
      }}
    >
      {children}
    </span>
  );
}
