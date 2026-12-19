import React, { useEffect, useMemo, useRef } from "react";
import { DataSet } from "vis-data";
import { Timeline } from "vis-timeline/standalone";
import "vis-timeline/styles/vis-timeline-graph2d.css";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { formatTimestamp, getSourceColor, hexToRgba } from "../constants";

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Compute uncertainty half-window in milliseconds for fuzzy low-confidence ranges
function getUncertaintyHalfWindowMs(ev) {
  if (ev.flag === "AMBIGUOUS_DATE") return 90 * 1000; // visual band + amber warning icon
  if (ev.confidence < 0.5) return 75 * 1000; // ASSUMED_YEAR fuzzy band
  if (ev.confidence < 0.78) return 45 * 1000; // ASSUMED_TIMEZONE fuzzy band
  return 0;
}

export default function TimelinePanel({
  events,
  sources,
  selectedEventId,
  highlightedEventIds,
  onSelectEvent,
  displayTz,
  focusRequest,
  anomalies,
}) {
  const containerRef = useRef(null);
  const timelineRef = useRef(null);
  const itemsRef = useRef(new DataSet());
  const groupsRef = useRef(new DataSet());
  const hasAutoFittedRef = useRef(false);

  // Build vis-timeline groups from sources (one lane per source)
  const groupData = useMemo(() => {
    const names = new Set(sources.map((s) => s.name));
    events.forEach((e) => {
      if (e.source_name) names.add(e.source_name);
    });
    return Array.from(names).map((name) => {
      const col = getSourceColor(name);
      const srcObj = sources.find((s) => s.name === name);
      const offset = srcObj ? Number(srcObj.clock_offset_seconds || 0) : 0;
      const offsetBadge =
        offset !== 0
          ? `<span style="margin-left:4px;font-size:9px;color:#fbbf24;font-family:monospace;">${offset > 0 ? "+" : ""}${offset}s</span>`
          : "";
      return {
        id: name,
        content: `<div style="display:flex;align-items:center;gap:5px;padding:2px 4px;">
          <span style="width:8px;height:8px;border-radius:999px;background:${col.hex};display:inline-block;"></span>
          <span>${escapeHtml(name)}</span>${offsetBadge}
        </div>`,
      };
    });
  }, [sources, events]);

  // Build vis-timeline items with sharp high-conf markers & fuzzy low-conf range bands
  const itemData = useMemo(() => {
    const highlightSet = new Set(highlightedEventIds || []);
    return events
      .filter((ev) => Boolean(ev.ts_utc_adjusted))
      .map((ev) => {
        const col = getSourceColor(ev.source_name);
        const tsMs = new Date(ev.ts_utc_adjusted).getTime();
        const isAmbiguous = ev.flag === "AMBIGUOUS_DATE" || ev.flag === "AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT";
        const isLowConf = ev.confidence < 0.78;
        const halfWin = getUncertaintyHalfWindowMs(ev);
        const isHighlighted = highlightSet.has(ev.id);

        const shortText = ev.description.length > 26 ? `${ev.description.slice(0, 25)}…` : ev.description;
        const warnPrefix = isAmbiguous ? "⚠ " : ev.flag === "ASSUMED_YEAR" ? "? " : "";
        const confPct = Math.round(ev.confidence * 100);

        const bgAlpha = isLowConf ? 0.2 : 0.34;
        const bgColor = isAmbiguous ? "rgba(245, 158, 11, 0.24)" : hexToRgba(col.hex, bgAlpha);
        const borderColor = isAmbiguous ? "#f59e0b" : col.hex;

        const tooltip = `
          <div>
            <div style="font-weight:700;color:${col.hex};margin-bottom:2px;">${escapeHtml(ev.source_name)} · ${confPct}% (${escapeHtml(ev.flag)})</div>
            <div style="margin-bottom:4px;">${escapeHtml(ev.description)}</div>
            <div style="font-family:monospace;font-size:10px;color:#94a3b8;">
              Display: ${escapeHtml(formatTimestamp(ev.ts_utc_adjusted, displayTz))} ${escapeHtml(displayTz)}<br/>
              Raw: ${escapeHtml(ev.raw_timestamp)}<br/>
              Origin: ${escapeHtml(ev.source_file)} : row ${ev.source_row}
            </div>
          </div>
        `;

        const classes = [
          isLowConf ? "fuzzy-band" : "sharp-point",
          isAmbiguous ? "ambiguous-item" : "",
          isHighlighted ? "anomaly-pulse" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const baseItem = {
          id: ev.id,
          group: ev.source_name,
          content: `<span style="color:#f1f5f9;">${warnPrefix}${escapeHtml(shortText)}</span>`,
          title: tooltip,
          className: classes,
          style: `background:${bgColor};border-color:${borderColor};color:#f8fafc;`,
        };

        if (isLowConf && halfWin > 0) {
          return {
            ...baseItem,
            type: "range",
            start: new Date(tsMs - halfWin),
            end: new Date(tsMs + halfWin),
          };
        }
        return {
          ...baseItem,
          type: "box",
          start: new Date(tsMs),
        };
      });
  }, [events, displayTz, highlightedEventIds]);

  // Add translucent red background band for any detected LOG_GAP anomalies
  const gapBackgroundItems = useMemo(() => {
    return (anomalies || [])
      .filter((a) => a.type === "LOG_GAP" && a.start_ts && a.end_ts)
      .map((a) => ({
        id: `bg-${a.id}`,
        group: a.source_name,
        start: new Date(a.start_ts),
        end: new Date(a.end_ts),
        type: "background",
        content: `<span style="font-size:9px;color:#fca5a5;font-family:monospace;padding:2px 4px;">GAP ${Math.round(a.duration_seconds / 60)}m</span>`,
        style: "background: rgba(239, 68, 68, 0.16); border-left: 1px dashed #ef4444; border-right: 1px dashed #ef4444;",
      }));
  }, [anomalies]);

  // Initialize vis-timeline once
  useEffect(() => {
    if (!containerRef.current || timelineRef.current) return;

    const timeline = new Timeline(containerRef.current, itemsRef.current, groupsRef.current, {
      stack: true,
      selectable: true,
      multiselect: false,
      zoomable: true,
      moveable: true,
      horizontalScroll: true,
      verticalScroll: true,
      zoomMin: 1000 * 60 * 5,
      zoomMax: 1000 * 60 * 60 * 24 * 60,
      margin: { item: 5, axis: 6 },
      orientation: "top",
      tooltip: { followMouse: true, overflowMethod: "cap" },
      format: {
        minorLabels: {
          minute: "HH:mm",
          hour: "HH:mm",
          day: "D MMM",
        },
        majorLabels: {
          minute: "D MMM YYYY",
          hour: "D MMM YYYY",
          day: "MMMM YYYY",
        },
      },
    });

    timeline.on("select", (props) => {
      if (props.items && props.items.length > 0) {
        const id = props.items[0];
        if (typeof id === "number" || /^\d+$/.test(String(id))) {
          onSelectEvent(Number(id));
        }
      } else {
        onSelectEvent(null);
      }
    });

    timelineRef.current = timeline;
    return () => {
      timeline.destroy();
      timelineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync groups and items smoothly
  useEffect(() => {
    const gs = groupsRef.current;
    const newGroupIds = new Set(groupData.map((g) => g.id));
    gs.getIds().forEach((id) => {
      if (!newGroupIds.has(id)) gs.remove(id);
    });
    gs.update(groupData);

    const ds = itemsRef.current;
    const combined = [...itemData, ...gapBackgroundItems];
    const newIds = new Set(combined.map((i) => i.id));
    ds.getIds().forEach((id) => {
      if (!newIds.has(id)) ds.remove(id);
    });
    ds.update(combined);

    // Fit full incident range cleanly after DOM settles (avoiding 2-minute zoom trap)
    if (events.length === 0) {
      hasAutoFittedRef.current = false;
    } else if (!hasAutoFittedRef.current && timelineRef.current) {
      hasAutoFittedRef.current = true;
      requestAnimationFrame(() => {
        fitToIncident(false);
        timelineRef.current?.redraw();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupData, itemData, gapBackgroundItems]);

  // Sync selection from Crime-Board / Anomaly click
  useEffect(() => {
    if (!timelineRef.current) return;
    if (selectedEventId) {
      timelineRef.current.setSelection([selectedEventId], { focus: false });
    } else {
      timelineRef.current.setSelection([]);
    }
  }, [selectedEventId]);

  // Jump/focus when triggered externally — preserve comfortable >=30m window when focusing
  useEffect(() => {
    if (!focusRequest || !timelineRef.current) return;
    const targetId = focusRequest.eventId;
    const item = itemsRef.current.get(targetId);
    if (item && item.start) {
      timelineRef.current.setSelection([targetId]);
      const win = timelineRef.current.getWindow();
      const span = win.end.getTime() - win.start.getTime();
      const center = new Date(item.start).getTime();
      // Keep at least a 30-minute window visible so context stays readable
      const targetSpan = Math.max(span, 30 * 60 * 1000);
      timelineRef.current.setWindow(
        new Date(center - targetSpan / 2),
        new Date(center + targetSpan / 2),
        { animation: { duration: 400, easingFunction: "easeInOutQuad" } }
      );
    }
  }, [focusRequest]);

  const fitToIncident = (animate = true) => {
    if (!timelineRef.current) return;
    // Exclude month-away ambiguous outliers so the full main incident range fills the screen
    const mainEvents = events.filter(
      (e) => e.ts_utc_adjusted && e.flag !== "AMBIGUOUS_DATE"
    );
    const pool = mainEvents.length > 0 ? mainEvents : events.filter((e) => e.ts_utc_adjusted);
    if (pool.length === 0) return;

    const times = pool.map((e) => new Date(e.ts_utc_adjusted).getTime()).sort((a, b) => a - b);
    const minT = times[0];
    const maxT = times[times.length - 1];
    const span = Math.max(maxT - minT, 30 * 60 * 1000);
    const pad = Math.round(span * 0.08);
    timelineRef.current.setWindow(new Date(minT - pad), new Date(maxT + pad), {
      animation: animate ? { duration: 350 } : false,
    });
  };

  const handleZoom = (factor) => {
    if (!timelineRef.current) return;
    const range = timelineRef.current.getWindow();
    const start = range.start.getTime();
    const end = range.end.getTime();
    const center = (start + end) / 2;
    const half = ((end - start) / 2) * factor;
    timelineRef.current.setWindow(new Date(center - half), new Date(center + half), { animation: { duration: 250 } });
  };

  return (
    <div className="flex h-full flex-col bg-noir-900">
      {/* Panel header */}
      <div className="flex items-center justify-between border-b border-noir-700 bg-noir-850 px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-sky-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Reconstructed Timeline
          </h2>
          <span className="hidden md:inline text-[10px] text-slate-400">
            (solid = high conf · dashed band = fuzzy · ⚠ = ambiguous · red zone = gap)
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => handleZoom(0.6)}
            title="Zoom in"
            className="rounded p-1 text-slate-400 hover:bg-noir-700 hover:text-slate-100"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => handleZoom(1.6)}
            title="Zoom out"
            className="rounded p-1 text-slate-400 hover:bg-noir-700 hover:text-slate-100"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => fitToIncident(true)}
            title="Fit full incident range"
            className="inline-flex items-center gap-1 rounded border border-noir-600 bg-noir-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-sky-500/60 hover:text-white"
          >
            <Maximize2 className="h-3 w-3" />
            Fit Full Range
          </button>
        </div>
      </div>

      {/* vis-timeline canvas */}
      <div className="relative flex-1 min-h-0">
        {events.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-medium text-slate-300">No forensic logs loaded yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Click <strong className="text-red-400">Load Demo Data</strong> or upload a CSV/JSON log to reconstruct the timeline.
            </p>
          </div>
        ) : null}
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
}
