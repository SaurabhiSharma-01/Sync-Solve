import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Clock, FileSearch } from "lucide-react";
import { api } from "./api";
import TopBar from "./components/TopBar";
import TimelinePanel from "./components/TimelinePanel";
import CrimeBoard from "./components/CrimeBoard";
import DetailDrawer from "./components/DetailDrawer";
import ClockSkewPanel from "./components/ClockSkewPanel";
import AnomaliesPanel from "./components/AnomaliesPanel";
import UploadModal from "./components/UploadModal";

export default function App() {
  const [sources, setSources] = useState([]);
  const [entities, setEntities] = useState([]);
  const [events, setEvents] = useState([]);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [anomalies, setAnomalies] = useState([]);

  const [filters, setFilters] = useState({
    source: "",
    entity: "",
    from: "",
    to: "",
    min_confidence: 0,
  });
  const [displayTz, setDisplayTz] = useState("Asia/Kolkata");
  const [correlationWindow, setCorrelationWindow] = useState(5);

  const [selectedEventId, setSelectedEventId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [highlightedEventIds, setHighlightedEventIds] = useState([]);
  const [focusRequest, setFocusRequest] = useState(null);

  const [bottomTab, setBottomTab] = useState("detail"); // "detail" | "skew" | "anomalies"
  const [uploadOpen, setUploadOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busySourceId, setBusySourceId] = useState(null);
  const [suggestions, setSuggestions] = useState({});
  const [toast, setToast] = useState(null);
  const windowTimerRef = useRef(null);

  const showToast = useCallback((message, tone = "info") => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const refreshData = useCallback(
    async (activeFilters = filters) => {
      try {
        const [srcs, ents, evs, gr, anoms] = await Promise.all([
          api.getSources(),
          api.getEntities(),
          api.getEvents(activeFilters),
          api.getGraph(activeFilters),
          api.getAnomalies(10, 3),
        ]);
        setSources(srcs);
        setEntities(ents);
        setEvents(evs);
        setGraph(gr);
        setAnomalies(anoms);
        if (gr?.window_minutes) {
          setCorrelationWindow(gr.window_minutes);
        }
      } catch (err) {
        showToast(`Backend unreachable: ${err.message}`, "error");
      }
    },
    [filters, showToast]
  );

  // Initial load on mount
  useEffect(() => {
    refreshData(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refetch filtered views whenever filters change
  useEffect(() => {
    const t = setTimeout(() => {
      Promise.all([api.getEvents(filters), api.getGraph(filters)])
        .then(([evs, gr]) => {
          setEvents(evs);
          setGraph(gr);
        })
        .catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [filters]);

  // Load detail provenance when selectedEventId changes (pass null to clear focus/selection)
  const handleSelectEvent = useCallback(async (eventId, shouldFocus = false) => {
    if (eventId === null || eventId === undefined) {
      setSelectedEventId(null);
      setSelectedDetail(null);
      setHighlightedEventIds([]);
      return;
    }
    setSelectedEventId(eventId);
    setBottomTab("detail");
    setDetailLoading(true);
    if (shouldFocus) {
      setFocusRequest({ eventId, nonce: Date.now() });
    }
    try {
      const detail = await api.getEventDetail(eventId);
      setSelectedDetail(detail);
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setDetailLoading(false);
    }
  }, [showToast]);

  const handleLoadDemo = async () => {
    setLoading(true);
    setSuggestions({});
    setHighlightedEventIds([]);
    try {
      const res = await api.loadDemo();
      await refreshData({ source: "", entity: "", from: "", to: "", min_confidence: 0 });
      setFilters({ source: "", entity: "", from: "", to: "", min_confidence: 0 });
      setSelectedEventId(null);
      setSelectedDetail(null);
      showToast(
        `Loaded ${res.sources_loaded} sources · ${res.total_events} events · ${res.total_links} links · ${res.anomaly_count} anomalies`,
        "success"
      );
    } catch (err) {
      showToast(`Failed to load demo: ${err.message}`, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (file, sourceType, defaultTz, sourceName) => {
    const res = await api.uploadLog(file, sourceType, defaultTz, sourceName);
    await refreshData(filters);
    showToast(
      `Ingested ${res.ingested_count} rows from ${res.source_file} (${res.flagged_count} flagged)`,
      "success"
    );
  };

  const handleReset = async () => {
    if (!window.confirm("Clear all loaded forensic logs and links?")) return;
    await api.resetAll();
    setSources([]);
    setEntities([]);
    setEvents([]);
    setGraph({ nodes: [], edges: [] });
    setAnomalies([]);
    setSuggestions({});
    setSelectedEventId(null);
    setSelectedDetail(null);
    setHighlightedEventIds([]);
    showToast("Database cleared.", "info");
  };

  const handleApplyOffset = async (sourceId, offsetSeconds) => {
    setBusySourceId(sourceId);
    try {
      const res = await api.setSourceOffset(sourceId, offsetSeconds, correlationWindow);
      await refreshData(filters);
      if (selectedEventId) {
        const updated = await api.getEventDetail(selectedEventId).catch(() => null);
        if (updated) setSelectedDetail(updated);
      }
      showToast(
        `${res.source.name}: offset ${offsetSeconds >= 0 ? "+" : ""}${offsetSeconds}s · ${res.link_count} links recomputed · ${res.anomaly_count} anomalies`,
        "success"
      );
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setBusySourceId(null);
    }
  };

  const handleSuggestOffset = async (sourceId) => {
    setBusySourceId(sourceId);
    try {
      const sug = await api.suggestOffset(sourceId);
      setSuggestions((prev) => ({ ...prev, [sourceId]: sug }));
      showToast(sug.message, "info");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setBusySourceId(null);
    }
  };

  const handleCorrelationWindowChange = (newWin) => {
    setCorrelationWindow(newWin);
    if (windowTimerRef.current) clearTimeout(windowTimerRef.current);
    windowTimerRef.current = setTimeout(async () => {
      try {
        const res = await api.recorrelate(newWin);
        const gr = await api.getGraph(filters);
        setGraph(gr);
        showToast(`Re-correlated with window ${newWin}m → ${res.link_count} links`, "info");
      } catch (err) {
        showToast(err.message, "error");
      }
    }, 300);
  };

  const handleJumpToAnomaly = (anom) => {
    const ids = anom.related_event_ids || [anom.event_id];
    setHighlightedEventIds(ids);
    const targetId = anom.event_id || ids[0];
    if (targetId) {
      handleSelectEvent(targetId, true);
    }
  };

  const handleExport = (fmt) => {
    const url = api.getReportUrl(fmt, displayTz);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const stats = useMemo(
    () => ({
      events: events.length,
      links: graph?.edges?.length || 0,
      ambiguous: events.filter((e) => e.flag === "AMBIGUOUS_DATE").length,
      anomalies: anomalies.length,
    }),
    [events, graph, anomalies]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-noir-950 text-slate-100">
      <TopBar
        sources={sources}
        entities={entities}
        filters={filters}
        onFiltersChange={setFilters}
        displayTz={displayTz}
        onDisplayTzChange={setDisplayTz}
        onLoadDemo={handleLoadDemo}
        onOpenUpload={() => setUploadOpen(true)}
        onReset={handleReset}
        onExport={handleExport}
        loading={loading}
        stats={stats}
      />

      {/* Main Split View: Left Timeline | Right Crime-Board */}
      <main className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12 border-b border-noir-700">
        <section className="lg:col-span-6 h-full min-h-[260px] border-b lg:border-b-0 lg:border-r border-noir-700 overflow-hidden">
          <TimelinePanel
            events={events}
            sources={sources}
            selectedEventId={selectedEventId}
            highlightedEventIds={highlightedEventIds}
            onSelectEvent={(id) => handleSelectEvent(id, false)}
            displayTz={displayTz}
            focusRequest={focusRequest}
            anomalies={anomalies}
          />
        </section>

        <section className="lg:col-span-6 h-full min-h-[260px] overflow-hidden">
          <CrimeBoard
            events={events}
            anomalies={anomalies}
            graph={graph}
            selectedEventId={selectedEventId}
            onSelectEvent={(id) => handleSelectEvent(id, true)}
            displayTz={displayTz}
          />
        </section>
      </main>

      {/* Bottom Dock: Event Detail | Clock Skew | Anomalies */}
      <section className="flex h-[250px] shrink-0 flex-col bg-noir-900">
        <div className="flex items-center gap-1 border-b border-noir-700 bg-noir-850 px-3 pt-1 shrink-0">
          <button
            onClick={() => setBottomTab("detail")}
            className={`inline-flex items-center gap-1.5 rounded-t border-b-2 px-3 py-1.5 text-xs font-semibold transition ${
              bottomTab === "detail"
                ? "border-sky-400 bg-noir-900 text-sky-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <FileSearch className="h-3.5 w-3.5" />
            Event Detail &amp; Provenance
            {selectedEventId && <span className="font-mono text-[10px] text-slate-500">#{selectedEventId}</span>}
          </button>

          <button
            onClick={() => setBottomTab("skew")}
            className={`inline-flex items-center gap-1.5 rounded-t border-b-2 px-3 py-1.5 text-xs font-semibold transition ${
              bottomTab === "skew"
                ? "border-amber-400 bg-noir-900 text-amber-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Clock Skew Correction
            {sources.some((s) => Number(s.clock_offset_seconds) !== 0) && (
              <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] text-amber-300">ACTIVE</span>
            )}
          </button>

          <button
            onClick={() => setBottomTab("anomalies")}
            className={`inline-flex items-center gap-1.5 rounded-t border-b-2 px-3 py-1.5 text-xs font-semibold transition ${
              bottomTab === "anomalies"
                ? "border-red-400 bg-noir-900 text-red-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Anomalies
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                anomalies.length > 0 ? "bg-red-500/25 text-red-300" : "bg-noir-700 text-slate-400"
              }`}
            >
              {anomalies.length}
            </span>
          </button>

          {/* Compact persistent side hint for quick access to anomalies */}
          <div className="ml-auto hidden sm:flex items-center gap-2 pb-1 text-[10px] font-mono text-slate-500">
            <span>Display TZ: <strong className="text-slate-300">{displayTz}</strong></span>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {bottomTab === "detail" && (
            <DetailDrawer
              event={selectedDetail}
              loading={detailLoading}
              displayTz={displayTz}
              onClose={() => {
                setSelectedEventId(null);
                setSelectedDetail(null);
                setHighlightedEventIds([]);
              }}
              onJumpToEvent={(id) => handleSelectEvent(id, true)}
            />
          )}

          {bottomTab === "skew" && (
            <div className="grid h-full grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-8 h-full overflow-hidden border-r border-noir-700">
                <ClockSkewPanel
                  sources={sources}
                  onApplyOffset={handleApplyOffset}
                  onSuggestOffset={handleSuggestOffset}
                  suggestions={suggestions}
                  busySourceId={busySourceId}
                />
              </div>
              <div className="hidden lg:flex lg:col-span-4 h-full flex-col overflow-hidden">
                <div className="border-b border-noir-700 bg-noir-850 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-red-300">
                  Live Anomalies ({anomalies.length})
                </div>
                <div className="flex-1 min-h-0">
                  <AnomaliesPanel
                    anomalies={anomalies}
                    displayTz={displayTz}
                    onJumpToAnomaly={handleJumpToAnomaly}
                  />
                </div>
              </div>
            </div>
          )}

          {bottomTab === "anomalies" && (
            <AnomaliesPanel
              anomalies={anomalies}
              displayTz={displayTz}
              onJumpToAnomaly={handleJumpToAnomaly}
            />
          )}
        </div>
      </section>

      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onUpload={handleUpload} />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 rounded-md border px-3.5 py-2 text-xs font-medium shadow-2xl transition ${
            toast.tone === "success"
              ? "border-emerald-500/50 bg-emerald-950/95 text-emerald-200"
              : toast.tone === "error"
              ? "border-red-500/50 bg-red-950/95 text-red-200"
              : "border-sky-500/50 bg-noir-850/95 text-sky-200"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
