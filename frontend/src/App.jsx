import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, API_UNAVAILABLE_MESSAGE } from "./api";
import { BrowserRouter, useLocation, useNavigate } from "./router";
import Layout from "./components/Layout";
import CaseSidebar from "./components/CaseSidebar";
import { DeleteCaseDialog, HelpDialog, NewCaseDialog } from "./components/CaseDialogs";
import { PageSkeleton } from "./components/Skeleton";
import { casePath, parseCaseRoute } from "./constants";
import WelcomePage from "./pages/WelcomePage";
import CaseSummaryPage from "./pages/CaseSummaryPage";
import EvidencePage from "./pages/EvidencePage";
import FixTimesPage from "./pages/FixTimesPage";
import TimelinePage from "./pages/TimelinePage";
import ConnectionsPage from "./pages/ConnectionsPage";
import RedFlagsPage from "./pages/RedFlagsPage";
import ReportPage from "./pages/ReportPage";

function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const route = parseCaseRoute(pathname);
  const activeCaseId = route.caseId;
  const activeSlug = route.slug || "summary";

  const [cases, setCases] = useState([]);
  const [casesLoaded, setCasesLoaded] = useState(false);

  // Per-case in-memory state (wiped cleanly whenever activeCaseId changes)
  const [activeCase, setActiveCase] = useState(null);
  const [sources, setSources] = useState([]);
  const [entities, setEntities] = useState([]);
  const [events, setEvents] = useState([]);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [anomalies, setAnomalies] = useState([]);
  const [suggestions, setSuggestions] = useState({});
  const [savedFilters, setSavedFilters] = useState({});
  const [displayTz, setDisplayTz] = useState("Asia/Kolkata");

  const [caseLoading, setCaseLoading] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [busySourceId, setBusySourceId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedIndicator, setSavedIndicator] = useState(false);

  // Sidebar & dialogs
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [undoToast, setUndoToast] = useState(null);

  const loadSeqRef = useRef(0);
  const savedTimerRef = useRef(null);
  const undoTimerRef = useRef(null);
  const lastSavedPageRef = useRef("");
  const searchInputRef = useRef(null);

  const flashSaved = useCallback(() => {
    setSavedIndicator(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedIndicator(false), 1800);
  }, []);

  const flashNotice = useCallback((msg) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? "" : prev));
    }, 3800);
  }, []);

  const clearInMemoryCaseData = useCallback(() => {
    setActiveCase(null);
    setSources([]);
    setEntities([]);
    setEvents([]);
    setGraph({ nodes: [], edges: [] });
    setAnomalies([]);
    setSuggestions({});
    setSavedFilters({});
  }, []);

  const fetchCasesList = useCallback(async () => {
    try {
      const list = await api.listCases();
      setCases(list);
      setError("");
      return list;
    } catch (err) {
      setError(err.message || API_UNAVAILABLE_MESSAGE);
      return [];
    } finally {
      setCasesLoaded(true);
    }
  }, []);

  const fetchCaseData = useCallback(
    async (caseId, markOpened = false) => {
      const seq = ++loadSeqRef.current;
      try {
        const [caseObj, srcs, ents, evs, gr, anoms] = await Promise.all([
          markOpened ? api.getCase(caseId) : api.updateCase(caseId, {}),
          api.getSources(caseId),
          api.getEntities(caseId),
          api.getEvents(caseId, {}),
          api.getGraph(caseId, {}),
          api.getAnomalies(caseId, 10, 3),
        ]);
        if (seq !== loadSeqRef.current) return; // Ignore stale response after case switch
        setActiveCase(caseObj);
        setSources(srcs);
        setEntities(ents);
        setEvents(evs);
        setGraph(gr);
        setAnomalies(anoms);
        setDisplayTz(caseObj.display_tz || "Asia/Kolkata");
        setSavedFilters(caseObj.filters || {});
        setCases((prev) =>
          prev
            .map((c) => (c.id === caseObj.id ? caseObj : c))
            .sort((a, b) => (b.last_opened_at || "").localeCompare(a.last_opened_at || ""))
        );
        setError("");
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(err.message || "Could not load this case.");
      }
    },
    []
  );

  // Initial mount: load cases
  useEffect(() => {
    fetchCasesList();
  }, [fetchCasesList]);

  // Root "/" redirects to last opened case if any exist
  useEffect(() => {
    if (!casesLoaded) return;
    if (activeCaseId === null && cases.length > 0) {
      const latest = cases[0];
      navigate(casePath(latest.id, latest.last_page || "summary"), { replace: true });
    }
  }, [casesLoaded, activeCaseId, cases, navigate]);

  // Whenever activeCaseId changes, clear ALL in-memory state first then load the new case
  useEffect(() => {
    if (!activeCaseId) {
      clearInMemoryCaseData();
      lastSavedPageRef.current = "";
      return;
    }
    clearInMemoryCaseData();
    setCaseLoading(true);
    lastSavedPageRef.current = `${activeCaseId}:${activeSlug}`;
    fetchCaseData(activeCaseId, true).finally(() => {
      setCaseLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCaseId]);

  // Save last_page whenever user navigates between the 7 steps inside the active case
  useEffect(() => {
    if (!activeCaseId || !activeCase || activeCase.id !== activeCaseId) return;
    const key = `${activeCaseId}:${activeSlug}`;
    if (lastSavedPageRef.current === key || activeCase.last_page === activeSlug) {
      lastSavedPageRef.current = key;
      return;
    }
    lastSavedPageRef.current = key;
    api
      .updateCase(activeCaseId, { last_page: activeSlug })
      .then((updated) => {
        setActiveCase(updated);
        setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        flashSaved();
      })
      .catch(() => {});
  }, [activeCaseId, activeSlug, activeCase, flashSaved]);

  // Keyboard shortcuts: Ctrl/Cmd+K focuses search, Esc closes drawer & dialogs
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.innerWidth < 900) {
          setDrawerOpen(true);
        } else if (sidebarCollapsed) {
          setSidebarCollapsed(false);
        }
        setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 40);
      } else if (e.key === "Escape") {
        setDrawerOpen(false);
        setNewCaseOpen(false);
        setHelpOpen(false);
        setDeleteTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarCollapsed]);

  // Handlers: Cases CRUD
  const handleCreateCase = async (name) => {
    try {
      const created = await api.createCase(name, displayTz);
      setCases((prev) => [created, ...prev]);
      flashSaved();
      navigate(casePath(created.id, "summary"));
    } catch (err) {
      setError(err.message || "Could not create case.");
    }
  };

  const handleSelectCase = (c) => {
    navigate(casePath(c.id, c.last_page || "summary"));
  };

  const handleRenameCase = async (caseId, newName) => {
    try {
      const updated = await api.updateCase(caseId, { name: newName });
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (activeCaseId === caseId) setActiveCase(updated);
      flashSaved();
    } catch (err) {
      setError(err.message || "Could not rename case.");
    }
  };

  const handleDuplicateCase = async (target) => {
    try {
      const dup = await api.duplicateCase(target.id);
      setCases((prev) => [dup, ...prev]);
      flashNotice(`Created copy: "${dup.name}".`);
      navigate(casePath(dup.id, dup.last_page || "summary"));
    } catch (err) {
      setError(err.message || "Could not duplicate case.");
    }
  };

  const handleConfirmDeleteCase = async (target) => {
    setDeleteTarget(null);
    try {
      await api.deleteCase(target.id);
      const remaining = cases.filter((c) => c.id !== target.id);
      setCases(remaining);

      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoToast({ caseId: target.id, name: target.name });
      undoTimerRef.current = setTimeout(() => {
        setUndoToast(null);
      }, 10_000);

      if (activeCaseId === target.id) {
        clearInMemoryCaseData();
        if (remaining.length > 0) {
          navigate(casePath(remaining[0].id, remaining[0].last_page || "summary"), { replace: true });
        } else {
          navigate("/", { replace: true });
        }
      }
    } catch (err) {
      setError(err.message || "Could not delete case.");
    }
  };

  const handleUndoDelete = async () => {
    if (!undoToast) return;
    const { caseId } = undoToast;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(null);
    try {
      const restored = await api.restoreCase(caseId);
      setCases((prev) =>
        [restored, ...prev.filter((c) => c.id !== restored.id)].sort((a, b) =>
          (b.last_opened_at || "").localeCompare(a.last_opened_at || "")
        )
      );
      flashNotice(`Restored "${restored.name}".`);
      navigate(casePath(restored.id, restored.last_page || "summary"));
    } catch (err) {
      setError(err.message || "Could not undo delete.");
    }
  };

  const handleStartDemoFromWelcome = async () => {
    setLoadingDemo(true);
    try {
      const created = await api.createCase("Demo case", "Asia/Kolkata");
      await api.loadDemo(created.id);
      const list = await fetchCasesList();
      setCases(list);
      navigate(casePath(created.id, "summary"));
    } catch (err) {
      setError(err.message || "Could not load demo case.");
    } finally {
      setLoadingDemo(false);
    }
  };

  // Handlers: Case-scoped actions
  const handleDisplayTzChange = async (newTz) => {
    setDisplayTz(newTz);
    if (!activeCaseId) return;
    try {
      const updated = await api.updateCase(activeCaseId, { display_tz: newTz });
      setActiveCase(updated);
      setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      flashSaved();
    } catch {
      // Keep local choice even if save fails momentarily
    }
  };

  const handleSaveFilters = async (nextFilters) => {
    setSavedFilters(nextFilters);
    if (!activeCaseId) return;
    try {
      const updated = await api.updateCase(activeCaseId, { filters: nextFilters });
      setActiveCase(updated);
      flashSaved();
    } catch {
      // silent
    }
  };

  const handleLoadDemoInCase = async () => {
    if (!activeCaseId) return;
    setLoadingDemo(true);
    setSuggestions({});
    try {
      const res = await api.loadDemo(activeCaseId);
      await fetchCaseData(activeCaseId, false);
      flashSaved();
      flashNotice(`Loaded ${res.sources_loaded} demo files (${res.total_events} events).`);
    } catch (err) {
      setError(err.message || "Could not load demo files.");
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleUploadFile = async (file, sourceType, defaultTz, sourceName) => {
    if (!activeCaseId) return;
    const res = await api.uploadLog(activeCaseId, file, sourceType, defaultTz, sourceName);
    await fetchCaseData(activeCaseId, false);
    flashSaved();
    flashNotice(`Added ${res.source_file} (${res.ingested_count} rows converted to one clock).`);
  };

  const handleApplyOffset = async (sourceId, offsetSeconds) => {
    if (!activeCaseId) return;
    setBusySourceId(sourceId);
    try {
      await api.setSourceOffset(activeCaseId, sourceId, offsetSeconds);
      await fetchCaseData(activeCaseId, false);
      flashSaved();
    } catch (err) {
      setError(err.message || "Could not adjust device clock.");
    } finally {
      setBusySourceId(null);
    }
  };

  const handleSuggestOffset = async (sourceId) => {
    if (!activeCaseId) return;
    setBusySourceId(sourceId);
    try {
      const sug = await api.suggestOffset(activeCaseId, sourceId);
      setSuggestions((prev) => ({ ...prev, [sourceId]: sug }));
    } catch (err) {
      setError(err.message || "Could not check this device clock.");
    } finally {
      setBusySourceId(null);
    }
  };

  const handleResolveDate = async (eventId, tsUtc, label) => {
    if (!activeCaseId) return;
    try {
      await api.resolveDate(activeCaseId, eventId, tsUtc, label);
      await fetchCaseData(activeCaseId, false);
      flashSaved();
      flashNotice(`Saved date choice: ${label}.`);
    } catch (err) {
      setError(err.message || "Could not save date choice.");
    }
  };

  const handleReportExported = async () => {
    if (!activeCaseId) return;
    await fetchCaseData(activeCaseId, false);
    flashSaved();
  };

  // Render content
  let mainContent;
  if (!casesLoaded) {
    mainContent = (
      <>
        <p role="status" className="mb-3 text-sm text-[#6B6358]">
          Connecting to Sync&amp;Solve... The server may take a minute to wake up.
        </p>
        <PageSkeleton />
      </>
    );
  } else if (!activeCaseId) {
    mainContent = (
      <WelcomePage
        onStartFirstCase={() => setNewCaseOpen(true)}
        onLoadDemoCase={handleStartDemoFromWelcome}
        loadingDemo={loadingDemo}
      />
    );
  } else if (caseLoading && !activeCase) {
    mainContent = <PageSkeleton />;
  } else if (activeSlug === "evidence") {
    mainContent = (
      <EvidencePage
        caseId={activeCaseId}
        sources={sources}
        events={events}
        onUploadFile={handleUploadFile}
        onLoadDemo={handleLoadDemoInCase}
        loadingDemo={loadingDemo}
      />
    );
  } else if (activeSlug === "fix-times") {
    mainContent = (
      <FixTimesPage
        caseId={activeCaseId}
        sources={sources}
        events={events}
        displayTz={displayTz}
        onApplyOffset={handleApplyOffset}
        onSuggestOffset={handleSuggestOffset}
        onResolveDate={handleResolveDate}
        suggestions={suggestions}
        busySourceId={busySourceId}
      />
    );
  } else if (activeSlug === "timeline") {
    mainContent = (
      <TimelinePage
        key={`tl-${activeCaseId}`}
        caseId={activeCaseId}
        sources={sources}
        entities={entities}
        events={events}
        anomalies={anomalies}
        displayTz={displayTz}
        savedFilters={savedFilters}
        onSaveFilters={handleSaveFilters}
      />
    );
  } else if (activeSlug === "connections") {
    mainContent = (
      <ConnectionsPage
        key={`cb-${activeCaseId}`}
        caseId={activeCaseId}
        events={events}
        anomalies={anomalies}
        graph={graph}
        displayTz={displayTz}
      />
    );
  } else if (activeSlug === "red-flags") {
    mainContent = (
      <RedFlagsPage
        caseId={activeCaseId}
        anomalies={anomalies}
        events={events}
        displayTz={displayTz}
      />
    );
  } else if (activeSlug === "report") {
    mainContent = (
      <ReportPage
        caseId={activeCaseId}
        caseName={activeCase?.name || "Case"}
        sources={sources}
        events={events}
        anomalies={anomalies}
        displayTz={displayTz}
        onReportExported={handleReportExported}
      />
    );
  } else {
    mainContent = (
      <CaseSummaryPage
        caseId={activeCaseId}
        sources={sources}
        events={events}
        anomalies={anomalies}
        displayTz={displayTz}
        onLoadDemo={handleLoadDemoInCase}
        onUploadFile={handleUploadFile}
        loadingDemo={loadingDemo}
      />
    );
  }

  return (
    <>
      <Layout
        activeCase={activeCase}
        activeSlug={activeSlug}
        onOpenDrawer={() => setDrawerOpen(true)}
        onRenameActiveCase={(name) => activeCaseId && handleRenameCase(activeCaseId, name)}
        savedIndicator={savedIndicator}
        error={error}
        onDismissError={() => setError("")}
        notice={notice}
        undoToast={undoToast}
        onUndoDelete={handleUndoDelete}
        sidebar={
          <CaseSidebar
            cases={cases}
            activeCaseId={activeCaseId}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
            drawerOpen={drawerOpen}
            onCloseDrawer={() => setDrawerOpen(false)}
            displayTz={displayTz}
            onDisplayTzChange={handleDisplayTzChange}
            onSelectCase={handleSelectCase}
            onOpenNewCase={() => setNewCaseOpen(true)}
            onRenameCase={handleRenameCase}
            onDuplicateCase={handleDuplicateCase}
            onRequestDeleteCase={(c) => setDeleteTarget(c)}
            onOpenHelp={() => setHelpOpen(true)}
            searchInputRef={searchInputRef}
          />
        }
      >
        {mainContent}
      </Layout>

      <NewCaseDialog
        open={newCaseOpen}
        onClose={() => setNewCaseOpen(false)}
        onCreate={handleCreateCase}
      />
      <DeleteCaseDialog
        targetCase={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteCase}
      />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
