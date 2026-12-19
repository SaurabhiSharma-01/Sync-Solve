import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, GanttChartSquare, List } from "lucide-react";
import { Link, useLocation } from "../router";
import {
  casePath,
  formatHourGroup,
  formatNiceTime,
  formatRelativeHint,
  getPlainTimeReason,
  getSourceStyle,
  needsAttention,
} from "../constants";
import { SourceBadge, SurenessPill } from "../components/Badges";
import TimelinePanel from "../components/TimelinePanel";
import { NextStepFooter } from "../components/Layout";
import HelpTip from "../components/HelpTip";

export default function TimelinePage({
  caseId,
  sources,
  entities,
  events,
  anomalies,
  displayTz,
  savedFilters,
  onSaveFilters,
}) {
  const { search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const initialEventId = params.get("event") ? Number(params.get("event")) : null;

  const [viewMode, setViewMode] = useState(savedFilters?.viewMode || "list");
  const [sourceFilter, setSourceFilter] = useState(savedFilters?.source || "");
  const [entityFilter, setEntityFilter] = useState(savedFilters?.entity || "");
  const [timeRange, setTimeRange] = useState(savedFilters?.timeRange || "all");
  const [onlyAttention, setOnlyAttention] = useState(Boolean(savedFilters?.onlyAttention));
  const [expandedId, setExpandedId] = useState(initialEventId);

  const updateFilter = (patch) => {
    const next = {
      viewMode,
      source: sourceFilter,
      entity: entityFilter,
      timeRange,
      onlyAttention,
      ...patch,
    };
    if (patch.viewMode !== undefined) setViewMode(patch.viewMode);
    if (patch.source !== undefined) setSourceFilter(patch.source);
    if (patch.entity !== undefined) setEntityFilter(patch.entity);
    if (patch.timeRange !== undefined) setTimeRange(patch.timeRange);
    if (patch.onlyAttention !== undefined) setOnlyAttention(patch.onlyAttention);
    if (onSaveFilters) onSaveFilters(next);
  };

  useEffect(() => {
    if (initialEventId) {
      setExpandedId(initialEventId);
      setTimeout(() => {
        const el = document.getElementById(`tl-row-${initialEventId}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    }
  }, [initialEventId]);

  const filtered = useMemo(() => {
    return events.filter((ev) => {
      if (sourceFilter && ev.source_name !== sourceFilter) return false;
      if (entityFilter) {
        const match = (ev.entities || []).some(
          (en) => `${en.type}:${en.value}` === entityFilter
        );
        if (!match) return false;
      }
      if (onlyAttention && !needsAttention(ev)) return false;
      if (timeRange !== "all" && ev.ts_utc_adjusted) {
        const mins = new Date(ev.ts_utc_adjusted).getUTCHours() * 60 + new Date(ev.ts_utc_adjusted).getUTCMinutes();
        if (timeRange === "early" && mins >= 16 * 60 + 30) return false;
        if (timeRange === "peak" && (mins < 16 * 60 + 30 || mins > 17 * 60)) return false;
        if (timeRange === "late" && mins <= 17 * 60) return false;
      }
      return true;
    });
  }, [events, sourceFilter, entityFilter, timeRange, onlyAttention]);

  // Group vertical timeline by hour
  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((ev, idx) => {
      const label = formatHourGroup(ev.ts_utc_adjusted, displayTz);
      if (!map.has(label)) map.set(label, []);
      map.get(label).push({ ev, prev: idx > 0 ? filtered[idx - 1] : null });
    });
    return Array.from(map.entries());
  }, [filtered, displayTz]);

  const selectedChartEvent = useMemo(
    () => filtered.find((e) => e.id === expandedId) || null,
    [filtered, expandedId]
  );

  if (events.length === 0) {
    return (
      <div className="case-card p-8 text-center">
        <h1 className="font-serif text-2xl font-bold text-[#1F1B16]">No evidence yet. Add your log files to begin.</h1>
        <p className="mt-2 text-[15px] text-[#6B6358]">
          Add files or load demo files on the Evidence page.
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
            Step 4 · Timeline
          </div>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
            Events in order, on one clock
          </h1>
        </div>

        {/* Toggle: Vertical list (default) | Horizontal chart */}
        <div className="inline-flex rounded-xl border border-[#D9D0BF] bg-[#FFFFFF] p-1">
          <button
            type="button"
            onClick={() => updateFilter({ viewMode: "list" })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[14px] font-semibold transition ${
              viewMode === "list" ? "bg-[#E3D3AE] text-[#1F1B16]" : "text-[#6B6358] hover:text-[#1F1B16]"
            }`}
          >
            <List className="h-4 w-4" aria-hidden="true" />
            List view
          </button>
          <button
            type="button"
            onClick={() => updateFilter({ viewMode: "chart" })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[14px] font-semibold transition ${
              viewMode === "chart" ? "bg-[#E3D3AE] text-[#1F1B16]" : "text-[#6B6358] hover:text-[#1F1B16]"
            }`}
          >
            <GanttChartSquare className="h-4 w-4" aria-hidden="true" />
            Chart view
          </button>
        </div>
      </div>

      {/* Max 4 filters visible */}
      <div className="case-card p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <div>
          <label htmlFor="tl-source" className="block mb-1 text-[13px] font-semibold text-[#534B41]">
            Source
          </label>
          <select
            id="tl-source"
            value={sourceFilter}
            onChange={(e) => updateFilter({ source: e.target.value })}
            className="w-full rounded-lg border border-[#D9D0BF] bg-[#FAF7F2] px-3 py-2 text-[14px] text-[#1F1B16]"
          >
            <option value="">All files</option>
            {sources.map((s) => (
              <option key={s.id} value={s.name}>
                {getSourceStyle(s.name).label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="tl-entity" className="block mb-1 text-[13px] font-semibold text-[#534B41]">
            Person, device, or place
            <HelpTip text="Filter to show only records that mention one specific person, IP address, device, or room." />
          </label>
          <select
            id="tl-entity"
            value={entityFilter}
            onChange={(e) => updateFilter({ entity: e.target.value })}
            className="w-full rounded-lg border border-[#D9D0BF] bg-[#FAF7F2] px-3 py-2 text-[14px] text-[#1F1B16]"
          >
            <option value="">Everyone and everything</option>
            {entities.slice(0, 35).map((en) => (
              <option key={`${en.type}:${en.value}`} value={`${en.type}:${en.value}`}>
                {en.value} ({en.type})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="tl-range" className="block mb-1 text-[13px] font-semibold text-[#534B41]">
            Time range
          </label>
          <select
            id="tl-range"
            value={timeRange}
            onChange={(e) => updateFilter({ timeRange: e.target.value })}
            className="w-full rounded-lg border border-[#D9D0BF] bg-[#FAF7F2] px-3 py-2 text-[14px] text-[#1F1B16]"
          >
            <option value="all">Whole case</option>
            <option value="early">Before 10:00 PM</option>
            <option value="peak">10:00 PM – 10:30 PM</option>
            <option value="late">After 10:30 PM</option>
          </select>
        </div>

        <label className="flex items-center gap-2.5 rounded-lg border border-[#D9D0BF] bg-[#FAF7F2] px-3 py-2.5 text-[14px] font-medium text-[#1F1B16] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyAttention}
            onChange={(e) => updateFilter({ onlyAttention: e.target.checked })}
            className="h-4 w-4 accent-[#B3261E]"
          />
          <span>Only needs attention</span>
        </label>
      </div>

      {/* Content */}
      {viewMode === "chart" ? (
        <div className="case-card p-5 space-y-4">
          <TimelinePanel
            events={filtered}
            sources={sources}
            selectedEventId={expandedId}
            onSelectEvent={(id) => setExpandedId(id)}
            displayTz={displayTz}
            anomalies={anomalies}
          />
          {selectedChartEvent && (
            <div className="rounded-xl border border-[#D9D0BF] bg-[#FAF7F2] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SourceBadge sourceName={selectedChartEvent.source_name} />
                  <span className="font-semibold text-[#1F1B16]">
                    {formatNiceTime(selectedChartEvent.ts_utc_adjusted, displayTz, true)}
                  </span>
                </div>
                <SurenessPill confidence={selectedChartEvent.confidence} flag={selectedChartEvent.flag} />
              </div>
              <p className="mt-2 text-[15px] text-[#1F1B16]">{selectedChartEvent.description}</p>
              <p className="mt-1 text-[13.5px] text-[#6B6358]">
                <strong>How we read this time:</strong> {getPlainTimeReason(selectedChartEvent)}
              </p>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-3 raw-log text-[12.5px] text-[#1F1B16]">
                {`Original record (${selectedChartEvent.source_file}, row ${selectedChartEvent.source_row})\n` +
                  JSON.stringify(selectedChartEvent.raw_record, null, 2)}
              </pre>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.length === 0 ? (
            <div className="case-card p-8 text-center text-[15px] text-[#6B6358]">
              No events match those filters. Clear a filter above to see more records.
            </div>
          ) : (
            grouped.map(([hourLabel, rows]) => (
              <section key={hourLabel} className="space-y-2.5">
                <h2 className="font-serif text-xl font-bold text-[#1F1B16] border-b border-[#D9D0BF] pb-1.5">
                  {hourLabel}
                </h2>
                <div className="space-y-2">
                  {rows.map(({ ev, prev }) => {
                    const isOpen = expandedId === ev.id;
                    const relHint = prev
                      ? formatRelativeHint(
                          ev.ts_utc_adjusted,
                          prev.ts_utc_adjusted,
                          `the ${getSourceStyle(prev.source_name).label.toLowerCase()} record`
                        )
                      : null;

                    return (
                      <div
                        key={ev.id}
                        id={`tl-row-${ev.id}`}
                        className={`case-card overflow-hidden transition ${
                          isOpen ? "border-[#1F1B16]" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : ev.id)}
                          aria-expanded={isOpen}
                          className="flex w-full flex-wrap items-center gap-3 px-4 py-3.5 text-left hover:bg-[#FAF7F2]"
                        >
                          <span className="w-40 shrink-0 text-[14px] font-semibold text-[#1F1B16]">
                            {formatNiceTime(ev.ts_utc_adjusted, displayTz)}
                          </span>
                          <SourceBadge sourceName={ev.source_name} />
                          <span className="flex-1 min-w-[200px] text-[15px] text-[#1F1B16]">
                            {ev.description}
                          </span>
                          <SurenessPill confidence={ev.confidence} flag={ev.flag} />
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-[#6B6358] shrink-0" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-[#6B6358] shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="border-t border-[#EAE2D3] bg-[#FAF7F2] px-5 py-4 space-y-3 text-[14px]">
                            <div className="flex flex-wrap gap-x-6 gap-y-1 text-[#423B32]">
                              <span>
                                <strong>How we read this time:</strong> {getPlainTimeReason(ev)}
                              </span>
                              {relHint && (
                                <span className="text-[#6B6358]">({relHint})</span>
                              )}
                            </div>

                            <div>
                              <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-[#6B6358]">
                                Original record · {ev.source_file}, row {ev.source_row}
                              </div>
                              <pre className="overflow-x-auto rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-3 raw-log text-[12.5px] leading-relaxed text-[#1F1B16]">
                                {JSON.stringify(ev.raw_record, null, 2)}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      <NextStepFooter
        to={casePath(caseId, "connections")}
        label="Connections"
        description="See how the key moments link together on the story board."
      />
    </div>
  );
}
