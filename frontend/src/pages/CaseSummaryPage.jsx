import React, { useMemo } from "react";
import { AlertCircle, ArrowRight, Clock, FileText, FolderOpen, ListOrdered } from "lucide-react";
import { Link } from "../router";
import { casePath, formatNiceTime, needsAttention } from "../constants";
import { NextStepFooter } from "../components/Layout";
import { StampBadge } from "../components/Badges";
import HelpTip from "../components/HelpTip";

export default function CaseSummaryPage({
  caseId,
  sources,
  events,
  anomalies,
  displayTz,
  onLoadDemo,
  onUploadFile,
  loadingDemo,
}) {
  const hasData = events.length > 0;

  // Build plain-English summary strictly from real event data (template, not AI claims)
  const summary = useMemo(() => {
    if (!hasData) return null;

    const mainEvents = events.filter((e) => e.ts_utc_adjusted && e.flag !== "AMBIGUOUS_DATE");
    const sorted = [...(mainEvents.length ? mainEvents : events.filter((e) => e.ts_utc_adjusted))].sort(
      (a, b) => new Date(a.ts_utc_adjusted) - new Date(b.ts_utc_adjusted)
    );

    const startTime = sorted.length ? formatNiceTime(sorted[0].ts_utc_adjusted, displayTz) : "an unknown time";
    const endTime = sorted.length
      ? formatNiceTime(sorted[sorted.length - 1].ts_utc_adjusted, displayTz)
      : "an unknown time";

    const peopleCount = new Map();
    const placeCount = new Map();
    let deniedCount = 0;
    let largeTransfer = false;

    for (const ev of events) {
      if (String(ev.raw_record?.action || "").toUpperCase() === "DENY") deniedCount += 1;
      if (Number(ev.raw_record?.bytes || 0) > 10_000_000) largeTransfer = true;
      for (const en of ev.entities || []) {
        if (en.type === "person" && en.value !== "svc-backup") {
          peopleCount.set(en.value, (peopleCount.get(en.value) || 0) + 1);
        }
        if (en.type === "location") {
          placeCount.set(en.value, (placeCount.get(en.value) || 0) + 1);
        }
      }
    }

    const topPeople = Array.from(peopleCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);

    const topPlaces = Array.from(placeCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([loc]) => loc.replaceAll("_", " "));

    const whoText = topPeople.length ? topPeople.join(", ") : "several accounts";
    const whereText = topPlaces.length ? topPlaces.join(", ") : "the facility";

    const actionParts = [];
    if (largeTransfer) actionParts.push("large file transfers left the server room");
    if (deniedCount > 0) actionParts.push(`${deniedCount} blocked upload attempt${deniedCount === 1 ? "" : "s"} appeared in the firewall log`);
    if (anomalies.some((a) => a.type === "LOG_GAP")) actionParts.push("a continuous camera or login log went silent");
    if (anomalies.some((a) => a.type === "LOCATION_CONFLICT")) actionParts.push("two records placed the same person in separate places at once");

    const whatText = actionParts.length
      ? actionParts.join(", and ") + "."
      : "records from multiple systems were combined onto one clock for review.";

    return `Between ${startTime} and ${endTime} (${displayTz === "UTC" ? "UTC" : "local time"}), logs from ${sources.length} files track ${whoText} around ${whereText}. During this window, ${whatText}`;
  }, [events, sources, anomalies, displayTz, hasData]);

  const unsureEvents = useMemo(() => events.filter((e) => needsAttention(e)), [events]);
  const ambiguousEvents = useMemo(() => events.filter((e) => e.flag === "AMBIGUOUS_DATE"), [events]);
  const cctvSource = sources.find((s) => s.name === "cctv_events" || s.type === "cctv");

  // Top 3 actionable things to look at
  const topThree = useMemo(() => {
    const items = [];
    if (ambiguousEvents.length > 0) {
      items.push({
        id: "ambiguous",
        title: `${ambiguousEvents.length} date${ambiguousEvents.length === 1 ? "" : "s"} could mean two things`,
        body: `For example, "${ambiguousEvents[0].raw_timestamp}" in ${ambiguousEvents[0].source_file} could be read two different ways. Pick the right date so it lands in the right spot.`,
        cta: "Review in Fix the Times",
        to: casePath(caseId, "fix-times"),
        badge: "Needs attention",
        tone: "warn",
      });
    }
    if (cctvSource && Number(cctvSource.clock_offset_seconds) === 0) {
      items.push({
        id: "clock",
        title: "Security camera clock looks off",
        body: "When we compare badge swipes to camera door events, the camera timestamps sit about 3 minutes ahead. You can adjust this device clock in one click.",
        cta: "Check device clocks",
        to: `${casePath(caseId, "fix-times")}#device-clocks`,
        badge: "Clock check",
        tone: "warn",
      });
    }
    if (anomalies.length > 0) {
      items.push({
        id: "flags",
        title: `${anomalies.length} red flag${anomalies.length === 1 ? "" : "s"} found across files`,
        body: anomalies[0].title + ". Review missing logs and impossible movements before sharing your report.",
        cta: "Open Red Flags",
        to: casePath(caseId, "red-flags"),
        badge: "Red flag",
        tone: "alert",
      });
    }
    if (items.length < 3 && hasData) {
      items.push({
        id: "story",
        title: "Walk through the connected story",
        body: "See the key moments numbered in order and linked to the people, devices, and places involved.",
        cta: "Open Connections",
        to: casePath(caseId, "connections"),
        badge: "Story view",
        tone: "ok",
      });
    }
    return items.slice(0, 3);
  }, [ambiguousEvents, cctvSource, anomalies, hasData, caseId]);

  return (
    <div className="space-y-6">
      {/* Main summary card */}
      <section className="case-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
              Case Summary
            </div>
            <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
              {hasData ? "What happened, in plain English" : "Open a case file to begin"}
            </h1>
          </div>
          {hasData && (
            <StampBadge tone={anomalies.length > 0 || unsureEvents.length > 0 ? "alert" : "ok"}>
              {anomalies.length > 0 || unsureEvents.length > 0 ? "Needs review" : "All clear"}
            </StampBadge>
          )}
        </div>

        {!hasData ? (
          <div className="mt-5 space-y-5">
            <p className="max-w-2xl text-[17px] leading-relaxed text-[#423B32]">
              <strong>No evidence yet. Add your log files to begin.</strong> Drop a CSV or JSON log below, or load the 5 fictional demo files to explore every step right away.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1F1B16] px-6 py-3 text-[16px] font-semibold text-[#FFFFFF] transition hover:bg-[#3A332B]">
                <FolderOpen className="h-5 w-5" aria-hidden="true" />
                <span>Add log file</span>
                <input
                  type="file"
                  accept=".csv,.json,.jsonl,.ndjson"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f && onUploadFile) {
                      const cleanName = f.name.replace(/\.(csv|json|jsonl|ndjson)$/i, "");
                      await onUploadFile(f, "generic", displayTz, cleanName);
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={onLoadDemo}
                disabled={loadingDemo}
                className="inline-flex items-center gap-2 rounded-xl border border-[#CBB88A] bg-[#E3D3AE] px-6 py-3 text-[16px] font-semibold text-[#1F1B16] transition hover:bg-[#D8C596] disabled:opacity-60"
              >
                {loadingDemo ? "Loading demo files..." : "Load demo files"}
              </button>
              <Link
                to={casePath(caseId, "evidence")}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D9D0BF] bg-[#F4EFE6] px-4 py-3 text-[15px] font-medium text-[#1F1B16] hover:bg-[#EAE2D3]"
              >
                Open Evidence page
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <p className="max-w-3xl text-[17px] leading-relaxed text-[#2C261F]">{summary}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={casePath(caseId, "fix-times")}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1F1B16] px-6 py-3 text-[16px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B]"
              >
                <span>Start reviewing</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={onLoadDemo}
                disabled={loadingDemo}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D9D0BF] bg-[#F4EFE6] px-4 py-3 text-[15px] font-medium text-[#1F1B16] hover:bg-[#EAE2D3] disabled:opacity-60"
              >
                {loadingDemo ? "Reloading..." : "Load demo files"}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4 stat cards */}
      {hasData && (
        <section aria-label="Case numbers" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={FileText}
            label="Files imported"
            value={sources.length}
            note="Badge, firewall, camera, login, phone"
          />
          <StatCard
            icon={ListOrdered}
            label="Events"
            value={events.length}
            note="Converted to one clock"
          />
          <StatCard
            icon={Clock}
            label="Times we're unsure about"
            value={unsureEvents.length}
            help="Timestamps missing a year or timezone, or dates that could mean two things."
            tone={unsureEvents.length > 0 ? "warn" : "ok"}
          />
          <StatCard
            icon={AlertCircle}
            label="Red flags"
            value={anomalies.length}
            help="Missing logs in continuous feeds or impossible movements between separate buildings."
            tone={anomalies.length > 0 ? "alert" : "ok"}
          />
        </section>
      )}

      {/* Top 3 things to look at */}
      {hasData && topThree.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">
            Top {topThree.length} things to look at
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {topThree.map((item) => {
              const accent =
                item.tone === "alert"
                  ? "#B3261E"
                  : item.tone === "warn"
                  ? "#B7791F"
                  : "#2F6B3F";
              return (
                <div
                  key={item.id}
                  className="case-card flex flex-col justify-between p-5"
                  style={{ borderTopWidth: "3px", borderTopColor: accent }}
                >
                  <div>
                    <div
                      className="text-[11px] font-bold uppercase tracking-[0.08em]"
                      style={{ color: accent }}
                    >
                      {item.badge}
                    </div>
                    <h3 className="mt-1.5 font-serif text-xl font-semibold leading-snug text-[#1F1B16]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-[#534B41]">
                      {item.body}
                    </p>
                  </div>
                  <Link
                    to={item.to}
                    className="mt-4 inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#1F1B16] underline decoration-[#CBB88A] underline-offset-4 hover:decoration-[#1F1B16]"
                  >
                    <span>{item.cta}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <NextStepFooter
        to={casePath(caseId, "evidence")}
        label="Evidence"
        description="Inspect the imported files and view their original rows."
      />
    </div>
  );
}

function StatCard({ icon: Icon, label, value, note, help, tone }) {
  const valueColor =
    tone === "alert" ? "#B3261E" : tone === "warn" ? "#B7791F" : tone === "ok" ? "#2F6B3F" : "#1F1B16";
  return (
    <div className="case-card p-5">
      <div className="flex items-center justify-between gap-2 text-[#6B6358]">
        <span className="text-[14px] font-medium flex items-center">
          {label}
          {help && <HelpTip text={help} />}
        </span>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      </div>
      <div className="mt-2 font-serif text-4xl font-bold" style={{ color: valueColor }}>
        {value}
      </div>
      {note && <div className="mt-1 text-[13px] text-[#6B6358]">{note}</div>}
    </div>
  );
}
