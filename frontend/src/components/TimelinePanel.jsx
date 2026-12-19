import React, { useEffect, useMemo, useRef } from "react";
import { DataSet } from "vis-data";
import { Timeline } from "vis-timeline/standalone";
import "vis-timeline/styles/vis-timeline-graph2d.css";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { formatNiceTime, getSourceStyle, getSureness } from "../constants";

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getUncertaintyHalfWindowMs(ev) {
  if (ev.flag === "AMBIGUOUS_DATE") return 90 * 1000;
  if (ev.confidence < 0.5) return 75 * 1000;
  if (ev.confidence < 0.78) return 45 * 1000;
  return 0;
}

export default function TimelinePanel({
  events,
  sources,
  selectedEventId,
  onSelectEvent,
  displayTz,
  anomalies,
}) {
  const containerRef = useRef(null);
  const timelineRef = useRef(null);
  const itemsRef = useRef(new DataSet());
  const groupsRef = useRef(new DataSet());
  const fittedRef = useRef(false);

  const groupData = useMemo(() => {
    const names = new Set(sources.map((s) => s.name));
    events.forEach((e) => {
      if (e.source_name) names.add(e.source_name);
    });
    return Array.from(names).map((name) => {
      const st = getSourceStyle(name);
      return {
        id: name,
        content: `<div style="display:flex;align-items:center;gap:6px;padding:2px 4px;color:#1F1B16;">
          <span style="width:9px;height:9px;border-radius:999px;background:${st.color};display:inline-block;"></span>
          <span>${escapeHtml(st.label)}</span>
        </div>`,
      };
    });
  }, [sources, events]);

  const itemData = useMemo(() => {
    return events
      .filter((ev) => Boolean(ev.ts_utc_adjusted))
      .map((ev) => {
        const st = getSourceStyle(ev.source_name);
        const sure = getSureness(ev.confidence, ev.flag);
        const tsMs = new Date(ev.ts_utc_adjusted).getTime();
        const isAmbiguous = ev.flag === "AMBIGUOUS_DATE";
        const isLowConf = ev.confidence < 0.78;
        const halfWin = getUncertaintyHalfWindowMs(ev);

        const shortText = ev.description.length > 26 ? `${ev.description.slice(0, 25)}…` : ev.description;
        const borderColor = isAmbiguous ? "#B7791F" : st.color;
        const bgColor = isAmbiguous ? "#FBF4E4" : st.bg;

        const tooltip = `
          <div style="font-family:Inter,sans-serif;">
            <div style="font-weight:700;color:${st.color};margin-bottom:2px;">${escapeHtml(st.label)} · ${escapeHtml(sure.label)}</div>
            <div style="margin-bottom:4px;color:#1F1B16;">${escapeHtml(ev.description)}</div>
            <div style="font-size:12px;color:#6B6358;">
              ${escapeHtml(formatNiceTime(ev.ts_utc_adjusted, displayTz, true))}<br/>
              Original file: ${escapeHtml(ev.source_file)} (row ${ev.source_row})
            </div>
          </div>
        `;

        const classes = [
          isLowConf ? "fuzzy-band" : "sharp-point",
          isAmbiguous ? "ambiguous-item" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const base = {
          id: ev.id,
          group: ev.source_name,
          content: `<span style="color:#1F1B16;font-weight:500;">${escapeHtml(shortText)}</span>`,
          title: tooltip,
          className: classes,
          style: `background:${bgColor};border-color:${borderColor};color:#1F1B16;`,
        };

        if (isLowConf && halfWin > 0) {
          return {
            ...base,
            type: "range",
            start: new Date(tsMs - halfWin),
            end: new Date(tsMs + halfWin),
          };
        }
        return {
          ...base,
          type: "box",
          start: new Date(tsMs),
        };
      });
  }, [events, displayTz]);

  const gapItems = useMemo(() => {
    return (anomalies || [])
      .filter((a) => a.type === "LOG_GAP" && a.start_ts && a.end_ts)
      .map((a) => ({
        id: `bg-${a.id}`,
        group: a.source_name,
        start: new Date(a.start_ts),
        end: new Date(a.end_ts),
        type: "background",
        content: `<span style="font-size:11px;color:#B3261E;font-weight:600;padding:2px 6px;">Missing logs (${Math.round(a.duration_seconds / 60)}m)</span>`,
        style: "background: rgba(179, 38, 30, 0.10); border-left: 1px dashed #B3261E; border-right: 1px dashed #B3261E;",
      }));
  }, [anomalies]);

  const fitFullIncident = (animate = true) => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    const main = events.filter((e) => e.ts_utc_adjusted && e.flag !== "AMBIGUOUS_DATE");
    const pool = main.length > 0 ? main : events.filter((e) => e.ts_utc_adjusted);
    if (!pool.length) return;
    const times = pool.map((e) => new Date(e.ts_utc_adjusted).getTime()).sort((a, b) => a - b);
    const minT = times[0];
    const maxT = times[times.length - 1];
    const span = Math.max(maxT - minT, 45 * 60 * 1000);
    const pad = Math.round(span * 0.08);
    timeline.setWindow(new Date(minT - pad), new Date(maxT + pad), {
      animation: animate ? { duration: 300 } : false,
    });
  };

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
      zoomMin: 1000 * 60 * 10,
      zoomMax: 1000 * 60 * 60 * 24 * 60,
      margin: { item: 6, axis: 8 },
      orientation: "top",
      tooltip: { followMouse: true, overflowMethod: "cap" },
    });

    timeline.on("select", (props) => {
      if (props.items && props.items.length > 0) {
        const id = props.items[0];
        if (typeof id === "number" || /^\d+$/.test(String(id))) {
          onSelectEvent(Number(id));
        }
      }
    });

    timelineRef.current = timeline;
    return () => {
      timeline.destroy();
      timelineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const gs = groupsRef.current;
    const newGroupIds = new Set(groupData.map((g) => g.id));
    gs.getIds().forEach((id) => {
      if (!newGroupIds.has(id)) gs.remove(id);
    });
    gs.update(groupData);

    const ds = itemsRef.current;
    const combined = [...itemData, ...gapItems];
    const newIds = new Set(combined.map((i) => i.id));
    ds.getIds().forEach((id) => {
      if (!newIds.has(id)) ds.remove(id);
    });
    ds.update(combined);

    if (events.length === 0) {
      fittedRef.current = false;
    } else if (!fittedRef.current && timelineRef.current) {
      fittedRef.current = true;
      setTimeout(() => {
        fitFullIncident(false);
        timelineRef.current?.redraw();
      }, 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupData, itemData, gapItems]);

  useEffect(() => {
    if (!timelineRef.current) return;
    if (selectedEventId) {
      timelineRef.current.setSelection([selectedEventId], { focus: false });
    } else {
      timelineRef.current.setSelection([]);
    }
  }, [selectedEventId]);

  const handleZoom = (factor) => {
    if (!timelineRef.current) return;
    const range = timelineRef.current.getWindow();
    const start = range.start.getTime();
    const end = range.end.getTime();
    const center = (start + end) / 2;
    const half = ((end - start) / 2) * factor;
    timelineRef.current.setWindow(new Date(center - half), new Date(center + half), {
      animation: { duration: 250 },
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#6B6358]">
        <span>Solid box = high certainty · Dashed box = time detail assumed · Red shade = missing logs</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleZoom(0.65)}
            className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-1.5 text-[#1F1B16] hover:bg-[#F4EFE6]"
            title="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.5)}
            className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-1.5 text-[#1F1B16] hover:bg-[#F4EFE6]"
            title="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fitFullIncident(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#1F1B16] hover:bg-[#F4EFE6]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit whole incident
          </button>
        </div>
      </div>

      <div ref={containerRef} className="w-full" style={{ height: "460px" }} />
    </div>
  );
}
