import React from "react";
import { AlertTriangle, ArrowRight, EyeOff, Users } from "lucide-react";
import { Link } from "../router";
import { casePath, formatNiceTime, getSourceStyle } from "../constants";
import { SourceBadge, StampBadge } from "../components/Badges";
import { NextStepFooter } from "../components/Layout";

function toPlainRedFlag(anom) {
  if (anom.type === "LOG_GAP") {
    const mins = Math.round(Number(anom.duration_seconds || 0) / 60);
    const srcLabel = getSourceStyle(anom.source_name).label;
    return {
      title: `Logs went silent for ${mins} minutes`,
      subtitle: `In ${srcLabel}`,
      whyMatters:
        "This file normally records activity every few minutes. A long silence can mean someone stopped the recording, unplugged a cable, or deleted lines.",
      Icon: EyeOff,
      kindLabel: "Missing logs",
    };
  }
  const locs = (anom.locations || []).map((l) => l.replaceAll("_", " "));
  return {
    title: `${anom.person || "A person"} appeared in two separate places at once`,
    subtitle: locs.length === 2 ? `${locs[0]} and ${locs[1]}` : "Two separate zones",
    whyMatters:
      "Those two places are in different parts of the site, so moving between them that fast is unlikely. This can point to a borrowed badge, a spoofed phone ping, or a device clock that is wrong.",
    Icon: Users,
    kindLabel: "Impossible movement",
  };
}

export default function RedFlagsPage({ caseId, anomalies, events, displayTz }) {
  const eventMap = new Map(events.map((e) => [e.id, e]));
  const shown = (anomalies || []).slice(0, 5);

  if (events.length === 0) {
    return (
      <div className="case-card p-8 text-center">
        <h1 className="font-serif text-2xl font-bold text-[#1F1B16]">No evidence yet. Add your log files to begin.</h1>
        <p className="mt-2 text-[15px] text-[#6B6358]">
          Add files or load demo files on the Evidence page to scan for red flags.
        </p>
        <Link
          to={casePath(caseId, "evidence")}
          className="mt-5 inline-flex rounded-xl bg-[#1F1B16] px-5 py-2.5 text-[15px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B]"
        >
          Go to Evidence
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
          Step 6 · Red Flags
        </div>
        <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
          Things that do not add up
        </h1>
        <p className="mt-1 max-w-3xl text-[16px] text-[#534B41]">
          We only flag missing logs in continuous feeds (cameras and login logs), and only flag movement conflicts between separate buildings after your clock fixes are applied.
        </p>
      </div>

      {shown.length === 0 ? (
        <div className="case-card p-8 text-center space-y-2">
          <StampBadge tone="ok">No red flags</StampBadge>
          <p className="font-serif text-xl font-semibold text-[#1F1B16] mt-2">
            Everything looks consistent right now
          </p>
          <p className="text-[15px] text-[#6B6358]">
            You can continue to the Report page to print or download this case file.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {shown.map((anom) => {
            const plain = toPlainRedFlag(anom);
            const Icon = plain.Icon || AlertTriangle;
            const involved = (anom.related_event_ids || [anom.event_id])
              .map((id) => eventMap.get(id))
              .filter(Boolean);
            const targetId = anom.event_id || involved[0]?.id;

            return (
              <article
                key={anom.id}
                className="case-card p-6 space-y-4"
                style={{ borderLeftWidth: "4px", borderLeftColor: "#B3261E" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg border border-[#E3B4B0] bg-[#FDF2F1] p-2.5 text-[#B3261E]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StampBadge tone="alert">{plain.kindLabel}</StampBadge>
                        <span className="text-[13px] font-medium text-[#6B6358]">
                          {plain.subtitle}
                        </span>
                      </div>
                      <h2 className="mt-1.5 font-serif text-2xl font-bold text-[#1F1B16]">
                        {plain.title}
                      </h2>
                    </div>
                  </div>
                  <div className="text-[13.5px] font-medium text-[#6B6358]">
                    {formatNiceTime(anom.start_ts, displayTz)}
                  </div>
                </div>

                <div className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] px-4 py-3 text-[15px] text-[#2C261F]">
                  <strong>Why this matters:</strong> {plain.whyMatters}
                </div>

                {involved.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[12px] font-bold uppercase tracking-wider text-[#6B6358]">
                      Events involved
                    </div>
                    <ul className="space-y-2">
                      {involved.map((ev) => (
                        <li
                          key={ev.id}
                          className="flex flex-wrap items-center gap-3 rounded-lg border border-[#EAE2D3] bg-[#FFFFFF] px-3 py-2 text-[14px]"
                        >
                          <span className="font-semibold text-[#1F1B16] whitespace-nowrap">
                            {formatNiceTime(ev.ts_utc_adjusted, displayTz, true)}
                          </span>
                          <SourceBadge sourceName={ev.source_name} />
                          <span className="flex-1 text-[#2C261F]">{ev.description}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {targetId && (
                  <div>
                    <Link
                      to={`${casePath(caseId, "timeline")}?event=${targetId}`}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#1F1B16] bg-[#FFFFFF] px-4 py-2 text-[14px] font-semibold text-[#1F1B16] transition hover:bg-[#1F1B16] hover:text-[#FFFFFF]"
                    >
                      <span>Show on timeline</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <NextStepFooter
        to={casePath(caseId, "report")}
        label="Report"
        description="Preview the printable case file and download a PDF or HTML copy."
      />
    </div>
  );
}
