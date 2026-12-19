import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Minus, Plus, RotateCcw } from "lucide-react";
import { Link, useLocation } from "../router";
import {
  casePath,
  formatCandidateDay,
  formatNiceTime,
  formatTimeOnly,
  getPlainTimeReason,
  getSourceStyle,
  needsAttention,
} from "../constants";
import { SourceBadge, SurenessPill } from "../components/Badges";
import { NextStepFooter } from "../components/Layout";
import HelpTip from "../components/HelpTip";

export default function FixTimesPage({
  caseId,
  sources,
  events,
  displayTz,
  onApplyOffset,
  onSuggestOffset,
  onResolveDate,
  suggestions,
  busySourceId,
}) {
  const { search } = useLocation();
  const [chip, setChip] = useState(() => (search.includes("attention") ? "attention" : "all"));
  const [draftOffsets, setDraftOffsets] = useState({});
  const [resolvingId, setResolvingId] = useState(null);

  useEffect(() => {
    const next = {};
    sources.forEach((s) => {
      next[s.id] = Math.round(Number(s.clock_offset_seconds || 0));
    });
    setDraftOffsets(next);
  }, [sources]);

  useEffect(() => {
    if (window.location.hash === "#device-clocks") {
      const el = document.getElementById("device-clocks");
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }
  }, []);

  const attentionEvents = useMemo(() => events.filter((e) => needsAttention(e)), [events]);
  const visibleEvents = chip === "attention" ? attentionEvents : events;

  const handleStepOffset = (srcId, delta) => {
    const current = draftOffsets[srcId] ?? 0;
    const nextVal = current + delta;
    setDraftOffsets((prev) => ({ ...prev, [srcId]: nextVal }));
    onApplyOffset(srcId, nextVal);
  };

  const handlePickDate = async (ev, alt) => {
    setResolvingId(ev.id);
    try {
      const dayLabel = formatCandidateDay(alt.ts_utc, displayTz);
      await onResolveDate(ev.id, alt.ts_utc, dayLabel);
    } finally {
      setResolvingId(null);
    }
  };

  // Compute live before/after 3-event order preview comparing a source against its nearest neighbor events
  const buildMiniPreview = (src) => {
    const srcEvents = events.filter((e) => e.source_id === src.id && e.ts_utc_original && e.flag !== "AMBIGUOUS_DATE");
    if (!srcEvents.length) return null;

    // Anchor on a mid-incident event from this source that has another source nearby
    const anchor = srcEvents[Math.min(Math.floor(srcEvents.length / 2), srcEvents.length - 1)];
    const anchorOrigMs = new Date(anchor.ts_utc_original).getTime();
    const draftOffset = Number(draftOffsets[src.id] ?? src.clock_offset_seconds ?? 0);
    const anchorAdjMs = anchorOrigMs + draftOffset * 1000;

    // Pick 2 closest events from OTHER sources around anchor time
    const neighbors = events
      .filter((e) => e.source_id !== src.id && e.ts_utc_adjusted && e.flag !== "AMBIGUOUS_DATE")
      .map((e) => ({
        ev: e,
        dist: Math.abs(new Date(e.ts_utc_adjusted).getTime() - anchorOrigMs),
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 2)
      .map((x) => x.ev);

    if (neighbors.length < 2) return null;

    const before = [
      { id: anchor.id, src: src.name, time: anchorOrigMs, desc: anchor.description, isTarget: true },
      ...neighbors.map((n) => ({
        id: n.id,
        src: n.source_name,
        time: new Date(n.ts_utc_adjusted).getTime(),
        desc: n.description,
        isTarget: false,
      })),
    ].sort((a, b) => a.time - b.time);

    const after = [
      { id: anchor.id, src: src.name, time: anchorAdjMs, desc: anchor.description, isTarget: true },
      ...neighbors.map((n) => ({
        id: n.id,
        src: n.source_name,
        time: new Date(n.ts_utc_adjusted).getTime(),
        desc: n.description,
        isTarget: false,
      })),
    ].sort((a, b) => a.time - b.time);

    const changed = before.map((x) => x.id).join(",") !== after.map((x) => x.id).join(",");
    return { before, after, changed, draftOffset };
  };

  if (events.length === 0) {
    return (
      <div className="case-card p-8 text-center">
        <h1 className="font-serif text-2xl font-bold text-[#1F1B16]">No evidence yet. Add your log files to begin.</h1>
        <p className="mt-2 text-[15px] text-[#6B6358]">
          Upload a CSV or JSON file or load the demo files on the Evidence page.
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
    <div className="space-y-8">
      <div>
        <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
          Step 3 · Fix the Times
        </div>
        <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
          Check unsure times and device clocks
        </h1>
        <p className="mt-1 max-w-3xl text-[16px] text-[#534B41]">
          We never silently guess. Every row shows what the file wrote, how we converted it to one clock
          <HelpTip text="Different systems write times differently. Converting to one clock puts every event in the same timezone so the order is trustworthy." />,
          and how sure we are.
        </p>
      </div>

      {/* Part A: Device clocks */}
      <section id="device-clocks" className="space-y-4">
        <div>
          <h2 className="font-serif text-2xl font-bold text-[#1F1B16] flex items-center">
            Device clocks
            <HelpTip text="Sometimes a camera or computer clock runs a few minutes fast or slow. Adjusting it slides all events from that file together." />
          </h2>
          <p className="mt-1 text-[15px] text-[#6B6358]">
            If one device's clock is wrong by a few minutes, events appear out of order. Use <strong>Suggest a fix</strong> to compare matching moments across files.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {sources.map((src) => {
            const st = getSourceStyle(src.name);
            const currentVal = draftOffsets[src.id] ?? Math.round(Number(src.clock_offset_seconds || 0));
            const sug = suggestions[src.id];
            const isBusy = busySourceId === src.id;
            const preview = buildMiniPreview(src);

            return (
              <div
                key={src.id}
                className="case-card p-5 space-y-4"
                style={{ borderLeftWidth: "4px", borderLeftColor: st.color }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <SourceBadge sourceName={src.name} />
                    <p className="mt-2 text-[15px] text-[#2C261F]">
                      {currentVal === 0
                        ? "This device's clock may be wrong."
                        : `This device's clock is adjusted by ${currentVal > 0 ? "+" : ""}${currentVal} seconds (${Math.abs(currentVal / 60).toFixed(1)} min ${currentVal < 0 ? "earlier" : "later"}).`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSuggestOffset(src.id)}
                    disabled={isBusy}
                    className="rounded-lg border border-[#CBB88A] bg-[#E3D3AE] px-3 py-1.5 text-[13px] font-semibold text-[#1F1B16] transition hover:bg-[#D8C596] disabled:opacity-60"
                  >
                    {isBusy ? "Checking..." : "Suggest a fix"}
                  </button>
                </div>

                {/* +/- seconds stepper */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[#6B6358]">Shift by:</span>
                  <div className="inline-flex items-center rounded-lg border border-[#D9D0BF] bg-[#FAF7F2]">
                    <button
                      type="button"
                      onClick={() => handleStepOffset(src.id, -60)}
                      disabled={isBusy}
                      className="px-2.5 py-1.5 text-[13px] font-semibold text-[#1F1B16] hover:bg-[#EAE2D3] rounded-l-lg"
                      title="Move 60 seconds earlier"
                    >
                      <span className="inline-flex items-center gap-0.5"><Minus className="h-3 w-3" />60s</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepOffset(src.id, -10)}
                      disabled={isBusy}
                      className="border-l border-[#D9D0BF] px-2.5 py-1.5 text-[13px] font-medium text-[#1F1B16] hover:bg-[#EAE2D3]"
                      title="Move 10 seconds earlier"
                    >
                      -10s
                    </button>
                    <span className="border-x border-[#D9D0BF] bg-[#FFFFFF] px-3 py-1.5 raw-log text-[14px] font-medium text-[#1F1B16] min-w-[74px] text-center">
                      {currentVal > 0 ? `+${currentVal}s` : `${currentVal}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStepOffset(src.id, 10)}
                      disabled={isBusy}
                      className="border-r border-[#D9D0BF] px-2.5 py-1.5 text-[13px] font-medium text-[#1F1B16] hover:bg-[#EAE2D3]"
                      title="Move 10 seconds later"
                    >
                      +10s
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepOffset(src.id, 60)}
                      disabled={isBusy}
                      className="px-2.5 py-1.5 text-[13px] font-semibold text-[#1F1B16] hover:bg-[#EAE2D3] rounded-r-lg"
                      title="Move 60 seconds later"
                    >
                      <span className="inline-flex items-center gap-0.5"><Plus className="h-3 w-3" />60s</span>
                    </button>
                  </div>

                  {currentVal !== 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftOffsets((prev) => ({ ...prev, [src.id]: 0 }));
                        onApplyOffset(src.id, 0);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[#6B6358] hover:bg-[#EAE2D3] hover:text-[#1F1B16]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  )}
                </div>

                {/* Suggestion box */}
                {sug && (
                  <div className="rounded-lg border border-[#E4CFA0] bg-[#FBF4E4] p-3 text-[14px] text-[#5C3D0A]">
                    <p className="leading-snug">{sug.message}</p>
                    {sug.reference_source && Math.round(sug.suggested_offset_seconds) !== currentVal && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = Math.round(sug.suggested_offset_seconds);
                          setDraftOffsets((prev) => ({ ...prev, [src.id]: target }));
                          onApplyOffset(src.id, target);
                        }}
                        disabled={isBusy}
                        className="mt-2 rounded-lg bg-[#1F1B16] px-3 py-1.5 text-[13px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B]"
                      >
                        Apply {sug.suggested_offset_seconds > 0 ? "+" : ""}
                        {Math.round(sug.suggested_offset_seconds)}s
                      </button>
                    )}
                    {sug.reference_source && Math.round(sug.suggested_offset_seconds) === currentVal && (
                      <div className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#2F6B3F]">
                        <CheckCircle2 className="h-4 w-4" />
                        Already aligned with {sug.reference_source.replaceAll("_", " ")}
                      </div>
                    )}
                  </div>
                )}

                {/* Live before/after 3-event mini preview */}
                {preview && (
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] p-3 sm:grid-cols-2 text-[12.5px]">
                    <div>
                      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[#6B6358]">
                        Before (file clock)
                      </div>
                      <ol className="space-y-1">
                        {preview.before.map((item, idx) => (
                          <li
                            key={`b-${item.id}`}
                            className={`rounded px-2 py-1 ${
                              item.isTarget ? "bg-[#E3D3AE]/70 font-semibold text-[#1F1B16]" : "text-[#534B41]"
                            }`}
                          >
                            {idx + 1}. {formatTimeOnly(new Date(item.time).toISOString(), displayTz)} ·{" "}
                            {getSourceStyle(item.src).label}
                          </li>
                        ))}
                      </ol>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[#2F6B3F]">
                        After ({preview.draftOffset > 0 ? `+${preview.draftOffset}s` : `${preview.draftOffset}s`})
                        {preview.changed ? " · order changed" : ""}
                      </div>
                      <ol className="space-y-1">
                        {preview.after.map((item, idx) => (
                          <li
                            key={`a-${item.id}`}
                            className={`rounded px-2 py-1 ${
                              item.isTarget ? "bg-[#FFFFFF] border border-[#CBB88A] font-semibold text-[#1F1B16]" : "text-[#534B41]"
                            }`}
                          >
                            {idx + 1}. {formatTimeOnly(new Date(item.time).toISOString(), displayTz)} ·{" "}
                            {getSourceStyle(item.src).label}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Part B: Timestamp table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">
            Converted times from every file
          </h2>
          <div className="inline-flex rounded-xl border border-[#D9D0BF] bg-[#FFFFFF] p-1">
            <button
              type="button"
              onClick={() => setChip("all")}
              className={`rounded-lg px-3.5 py-1.5 text-[14px] font-semibold transition ${
                chip === "all" ? "bg-[#E3D3AE] text-[#1F1B16]" : "text-[#6B6358] hover:text-[#1F1B16]"
              }`}
            >
              All ({events.length})
            </button>
            <button
              type="button"
              onClick={() => setChip("attention")}
              className={`rounded-lg px-3.5 py-1.5 text-[14px] font-semibold transition ${
                chip === "attention" ? "bg-[#FDF2F1] text-[#B3261E]" : "text-[#6B6358] hover:text-[#1F1B16]"
              }`}
            >
              Needs attention ({attentionEvents.length})
            </button>
          </div>
        </div>

        <div className="case-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#D9D0BF] bg-[#FAF7F2] text-[13px] font-semibold text-[#534B41]">
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">What the file says</th>
                  <th className="px-4 py-3">What we understood</th>
                  <th className="px-4 py-3">In your timezone</th>
                  <th className="px-4 py-3">
                    How sure
                    <HelpTip text="High means date, time, and timezone were explicit. Fairly sure means one detail was assumed. Unsure means something important is missing or could mean two dates." />
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[15px] text-[#6B6358]">
                      Nothing needs attention right now. Every timestamp looks clear.
                    </td>
                  </tr>
                ) : (
                  visibleEvents.map((ev) => {
                    const needs = needsAttention(ev);
                    const isAmbiguous = ev.flag === "AMBIGUOUS_DATE" && Array.isArray(ev.alternatives) && ev.alternatives.length >= 2;
                    return (
                      <tr
                        key={ev.id}
                        className={`border-b border-[#EAE2D3] align-top ${
                          isAmbiguous ? "bg-[#FFF9EE]" : "hover:bg-[#FAF7F2]"
                        }`}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <SourceBadge sourceName={ev.source_name} />
                          <div className="mt-1 text-[12px] text-[#6B6358]">
                            Row {ev.source_row}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="raw-log rounded bg-[#F4EFE6] px-2 py-0.5 text-[13px] text-[#1F1B16] whitespace-nowrap">
                            {ev.raw_timestamp}
                          </span>
                        </td>
                        <td className="px-4 py-3 min-w-[240px]">
                          <div className="text-[14px] text-[#1F1B16]">{ev.description}</div>
                          {needs && (
                            <p className="mt-1 text-[13px] font-medium text-[#8A5A0F]">
                              {getPlainTimeReason(ev)}
                            </p>
                          )}
                          {isAmbiguous && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="text-[12.5px] font-semibold text-[#6B6358]">Pick the right date:</span>
                              {ev.alternatives.map((alt, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={resolvingId === ev.id}
                                  onClick={() => handlePickDate(ev, alt)}
                                  className="rounded-lg border border-[#1F1B16] bg-[#FFFFFF] px-3 py-1 text-[13px] font-semibold text-[#1F1B16] transition hover:bg-[#1F1B16] hover:text-[#FFFFFF] disabled:opacity-50"
                                >
                                  {formatCandidateDay(alt.ts_utc, displayTz)}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-medium text-[#1F1B16]">
                            {formatNiceTime(ev.ts_utc_adjusted, displayTz, true)}
                          </div>
                          {Number(ev.clock_offset_seconds) !== 0 && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[#8A5A0F]">
                              <Clock className="h-3 w-3" />
                              Clock adjusted {Number(ev.clock_offset_seconds) > 0 ? "+" : ""}
                              {Math.round(Number(ev.clock_offset_seconds))}s
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <SurenessPill confidence={ev.confidence} flag={ev.flag} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <NextStepFooter
        to={casePath(caseId, "timeline")}
        label="Timeline"
        description="Read the whole sequence in order, hour by hour."
      />
    </div>
  );
}
