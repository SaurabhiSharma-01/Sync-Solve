import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  FileText,
  HelpCircle,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  CASE_STATUS_META,
  TIMEZONE_OPTIONS,
  formatRelativeOpened,
  getCaseDateGroup,
} from "../constants";

export default function CaseSidebar({
  cases,
  activeCaseId,
  collapsed,
  onToggleCollapse,
  drawerOpen,
  onCloseDrawer,
  displayTz,
  onDisplayTzChange,
  onSelectCase,
  onOpenNewCase,
  onRenameCase,
  onDuplicateCase,
  onRequestDeleteCase,
  onOpenHelp,
  searchInputRef,
}) {
  const [query, setQuery] = useState("");
  const [openMenuId, setOpenMenuId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState("");
  const editInputRef = useRef(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // Close menus on Esc
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpenMenuId(null);
        setEditingId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter((c) => c.name.toLowerCase().includes(q));
  }, [cases, query]);

  const grouped = useMemo(() => {
    const buckets = { Today: [], Yesterday: [], Earlier: [] };
    filtered.forEach((c) => {
      const g = getCaseDateGroup(c.last_opened_at);
      buckets[g].push(c);
    });
    return ["Today", "Yesterday", "Earlier"]
      .filter((label) => buckets[label].length > 0)
      .map((label) => ({ label, items: buckets[label] }));
  }, [filtered]);

  const commitRename = async (caseId) => {
    const trimmed = editValue.trim();
    setEditingId(null);
    if (trimmed) {
      await onRenameCase(caseId, trimmed);
    }
  };

  const renderSidebarBody = (isRail) => (
    <div className="flex h-full flex-col bg-[#EFE9DC] border-r border-[#D9D0BF] text-[#1F1B16]">
      {/* Top: Brand + Collapse toggle */}
      <div className={`flex items-start ${isRail ? "justify-center px-2 py-4" : "justify-between px-4 pt-4 pb-3"}`}>
        {!isRail && (
          <div className="min-w-0">
            <div className="font-serif text-[23px] font-bold leading-none tracking-tight text-[#1F1B16]">
              Sync<span className="text-[#B3261E]">&amp;</span>Solve
            </div>
            <div className="mt-1 text-[12px] text-[#6B6358]">
              Sync the clocks. Solve the case.
            </div>
          </div>
        )}
        {drawerOpen ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="Close cases menu"
            className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-1.5 text-[#1F1B16] hover:bg-[#F4EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isRail ? "Expand sidebar" : "Collapse sidebar"}
            title={isRail ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-1.5 text-[#534B41] hover:bg-[#F4EFE6] hover:text-[#1F1B16]"
          >
            {isRail ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Primary "+ New case" button */}
      <div className={isRail ? "px-2 pb-3 flex justify-center" : "px-4 pb-3"}>
        <button
          type="button"
          onClick={onOpenNewCase}
          title="New case"
          aria-label="New case"
          className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F1B16] text-[#FFFFFF] font-semibold transition hover:bg-[#3A332B] ${
            isRail ? "h-10 w-10" : "w-full px-3.5 py-2.5 text-[14.5px]"
          }`}
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isRail && <span>New case</span>}
        </button>
      </div>

      {/* Search box */}
      {!isRail && (
        <div className="px-4 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6358]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cases"
              aria-label="Search cases"
              className="w-full rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] pl-8 pr-3 py-1.5 text-[14px] text-[#1F1B16] placeholder-[#6B6358]"
            />
          </div>
        </div>
      )}

      {/* Case list grouped by Today / Yesterday / Earlier */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-4">
        {isRail ? (
          <div className="flex flex-col items-center gap-2 pt-1">
            {cases.slice(0, 12).map((c) => {
              const isActive = Number(c.id) === Number(activeCaseId);
              return (
                <button
                  key={c.id}
                  type="button"
                  title={`${c.name} (${CASE_STATUS_META[c.status]?.label || "Empty"})`}
                  onClick={() => onSelectCase(c)}
                  className={`flex h-10 w-10 items-center justify-center rounded-lg border transition ${
                    isActive
                      ? "border-[#1F1B16] bg-[#E3D3AE] text-[#1F1B16]"
                      : "border-[#D9D0BF] bg-[#FFFFFF] text-[#534B41] hover:bg-[#FAF7F2]"
                  }`}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        ) : grouped.length === 0 ? (
          <div className="px-3 py-6 text-center text-[13.5px] text-[#6B6358]">
            {query ? "No cases match your search." : "No cases yet. Click + New case to start."}
          </div>
        ) : (
          grouped.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[#6B6358]">
                {group.label}
              </div>
              <ul className="space-y-1">
                {group.items.map((c) => {
                  const isActive = Number(c.id) === Number(activeCaseId);
                  const meta = CASE_STATUS_META[c.status] || CASE_STATUS_META.empty;
                  const isEditing = editingId === c.id;
                  const menuOpen = openMenuId === c.id;

                  return (
                    <li key={c.id} className="relative group">
                      {isEditing ? (
                        <div className="rounded-lg border border-[#1F1B16] bg-[#FFFFFF] px-2.5 py-2">
                          <input
                            ref={editInputRef}
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onBlur={() => commitRename(c.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename(c.id);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            aria-label="Rename case"
                            className="w-full text-[14px] font-semibold text-[#1F1B16] focus:outline-none"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectCase(c);
                            if (drawerOpen) onCloseDrawer();
                          }}
                          className={`w-full rounded-lg px-3 py-2.5 pr-9 text-left transition relative ${
                            isActive
                              ? "bg-[#E3D3AE] text-[#1F1B16] border border-[#CBB88A]"
                              : "border border-transparent hover:bg-[#E5DEC9]/70 text-[#1F1B16]"
                          }`}
                        >
                          {isActive && (
                            <span
                              className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#1F1B16]"
                              aria-hidden="true"
                            />
                          )}
                          <div className="truncate text-[14.5px] font-semibold leading-snug">
                            {c.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-[#575046]">
                            <span>Last opened {formatRelativeOpened(c.last_opened_at)}</span>
                          </div>
                          <div className="mt-1.5">
                            <span
                              className="inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                              style={{
                                color: meta.color,
                                backgroundColor: meta.bg,
                                borderColor: meta.border,
                              }}
                            >
                              {meta.label}
                            </span>
                          </div>
                        </button>
                      )}

                      {/* Hover / focus three-dot menu trigger */}
                      {!isEditing && (
                        <button
                          type="button"
                          aria-label={`Actions for ${c.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(menuOpen ? null : c.id);
                          }}
                          className={`absolute right-1.5 top-2 rounded-md p-1 text-[#534B41] transition hover:bg-[#FFFFFF] hover:text-[#1F1B16] ${
                            menuOpen ? "opacity-100 bg-[#FFFFFF]" : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                          }`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      )}

                      {/* Dropdown menu */}
                      {menuOpen && (
                        <div
                          onMouseLeave={() => setOpenMenuId(null)}
                          className="absolute right-1 top-9 z-40 w-40 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] p-1 shadow-paper"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(null);
                              setEditValue(c.name);
                              setEditingId(c.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-[#1F1B16] hover:bg-[#F4EFE6]"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(null);
                              onDuplicateCase(c);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-[#1F1B16] hover:bg-[#F4EFE6]"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Duplicate
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(null);
                              onRequestDeleteCase(c);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13.5px] text-[#B3261E] hover:bg-[#FDF2F1]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      {/* Bottom: Timezone selector + Help */}
      <div className={`border-t border-[#D9D0BF] bg-[#E9E2D4] ${isRail ? "p-2 flex flex-col items-center gap-2" : "p-3 space-y-2.5"}`}>
        {!isRail && (
          <div>
            <label htmlFor="sidebar-tz" className="block mb-1 text-[11px] font-bold uppercase tracking-wider text-[#6B6358]">
              Timezone
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="sidebar-tz"
                value={displayTz}
                onChange={(e) => onDisplayTzChange(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-2.5 py-1.5 text-[13px] font-medium text-[#1F1B16]"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onDisplayTzChange(displayTz === "UTC" ? "Asia/Kolkata" : "UTC")}
                className={`rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition ${
                  displayTz === "UTC"
                    ? "border-[#1F1B16] bg-[#1F1B16] text-[#FFFFFF]"
                    : "border-[#D9D0BF] bg-[#FFFFFF] text-[#1F1B16] hover:bg-[#F4EFE6]"
                }`}
              >
                UTC
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenHelp}
          title="Help — 7 step guide"
          className={`inline-flex items-center justify-center gap-2 rounded-lg text-[13.5px] font-medium text-[#534B41] transition hover:bg-[#DFD7C5] hover:text-[#1F1B16] ${
            isRail ? "h-10 w-10" : "w-full justify-start px-2.5 py-1.5"
          }`}
        >
          <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isRail && <span>Help (how the 7 steps work)</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar (280px or collapsed 64px rail) */}
      <aside
        aria-label="Cases sidebar"
        className="desktop-sidebar-shell no-print shrink-0 h-screen sticky top-0 transition-all duration-200"
        style={{ width: collapsed ? "64px" : "280px" }}
      >
        <div className="w-full h-full">{renderSidebarBody(collapsed)}</div>
      </aside>

      {/* Mobile/tablet slide-in drawer under 900px */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Cases navigation drawer"
        >
          <div className="w-[280px] max-w-[85vw] h-full shadow-2xl">
            {renderSidebarBody(false)}
          </div>
          <div
            className="flex-1 bg-[#1F1B16]/45"
            onClick={onCloseDrawer}
            aria-hidden="true"
          />
        </div>
      )}
    </>
  );
}
