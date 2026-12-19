import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Menu } from "lucide-react";
import { Link } from "../router";
import { CASE_STATUS_META, ROUTE_STEPS, casePath } from "../constants";

export default function Layout({
  children,
  sidebar,
  activeCase,
  activeSlug,
  onOpenDrawer,
  onRenameActiveCase,
  savedIndicator,
  error,
  onDismissError,
  notice,
  undoToast,
  onUndoDelete,
}) {
  const currentStep = ROUTE_STEPS.find((s) => s.slug === activeSlug) || ROUTE_STEPS[0];
  const progressPct = Math.round((currentStep.num / ROUTE_STEPS.length) * 100);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const titleInputRef = useRef(null);

  useEffect(() => {
    if (activeCase) {
      document.title = `${currentStep.title} · ${activeCase.name} · Sync&Solve`;
    } else {
      document.title = "Sync&Solve";
    }
  }, [currentStep.title, activeCase]);

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  const startRename = () => {
    if (!activeCase) return;
    setTitleDraft(activeCase.name);
    setEditingTitle(true);
  };

  const commitRename = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && activeCase && trimmed !== activeCase.name) {
      await onRenameActiveCase(trimmed);
    }
  };

  const statusMeta = activeCase
    ? CASE_STATUS_META[activeCase.status] || CASE_STATUS_META.empty
    : null;

  return (
    <div className="flex min-h-screen bg-[#F4EFE6] text-[#1F1B16]">
      {/* Left Case Management Sidebar */}
      {sidebar}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Main Header: menu button (mobile) + click-to-rename case name + quiet Saved indicator */}
        <header className="no-print border-b border-[#D9D0BF] bg-[#FFFFFF]">
          <div className="mx-auto max-w-6xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onOpenDrawer}
                aria-label="Open cases menu"
                className="mobile-menu-trigger items-center justify-center rounded-lg border border-[#D9D0BF] bg-[#F4EFE6] p-2 text-[#1F1B16] hover:bg-[#EAE2D3]"
              >
                <Menu className="h-5 w-5" />
              </button>

              {activeCase && (
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
                      Case #{activeCase.id}
                    </span>
                    {statusMeta && (
                      <span
                        className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          color: statusMeta.color,
                          backgroundColor: statusMeta.bg,
                          borderColor: statusMeta.border,
                        }}
                      >
                        {statusMeta.label}
                      </span>
                    )}
                  </div>
                  {editingTitle ? (
                    <input
                      ref={titleInputRef}
                      type="text"
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") setEditingTitle(false);
                      }}
                      aria-label="Rename current case"
                      className="mt-0.5 rounded border border-[#1F1B16] bg-[#FAF7F2] px-2 py-0.5 font-serif text-[22px] font-bold text-[#1F1B16] focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={startRename}
                      title="Click to rename this case"
                      className="mt-0.5 block max-w-full truncate rounded text-left font-serif text-[22px] font-bold leading-tight text-[#1F1B16] hover:underline decoration-[#CBB88A] underline-offset-4"
                    >
                      {activeCase.name}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Quiet Saved indicator */}
            {activeCase && (
              <div
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 text-[13px] font-medium transition-opacity duration-300 ${
                  savedIndicator ? "opacity-100 text-[#2F6B3F]" : "opacity-0 text-[#6B6358]"
                }`}
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Saved</span>
              </div>
            )}
          </div>

          {/* 7 numbered manila tabs across the top of the main area */}
          {activeCase && (
            <nav aria-label="Case file steps" className="border-t border-[#EAE2D3] bg-[#F4EFE6]">
              <div className="mx-auto max-w-6xl px-5 pt-2.5 flex items-end gap-1 overflow-x-auto">
                {ROUTE_STEPS.map((step) => {
                  const isActive = step.slug === currentStep.slug;
                  return (
                    <Link
                      key={step.slug}
                      to={casePath(activeCase.id, step.slug)}
                      aria-current={isActive ? "page" : undefined}
                      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-t-lg border px-3.5 py-2 text-[14px] font-medium transition ${
                        isActive
                          ? "border-[#CBB88A] border-b-[#E3D3AE] bg-[#E3D3AE] text-[#1F1B16] font-semibold"
                          : "border-transparent bg-transparent text-[#575046] hover:bg-[#EBE3D4] hover:text-[#1F1B16]"
                      }`}
                    >
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[12px] font-bold ${
                          isActive ? "bg-[#1F1B16] text-[#FFFFFF]" : "bg-[#DFD6C5] text-[#4B443B]"
                        }`}
                      >
                        {step.num}
                      </span>
                      <span>{step.label}</span>
                    </Link>
                  );
                })}
              </div>
              <div className="h-1 w-full bg-[#DFD6C5]">
                <div
                  className="h-full bg-[#1F1B16] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                  aria-hidden="true"
                />
              </div>
            </nav>
          )}
        </header>

        {/* Friendly error banner */}
        {error && (
          <div className="no-print mx-auto max-w-6xl w-full px-5 pt-4">
            <div
              role="alert"
              className="flex items-center justify-between gap-4 rounded-xl border border-[#E3B4B0] bg-[#FDF2F1] px-4 py-3 text-[15px] text-[#7D1A14]"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={onDismissError}
                className="rounded-md border border-[#D49792] px-2.5 py-1 text-[13px] font-semibold hover:bg-[#F9E3E1]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Quiet status toast */}
        {notice && (
          <div className="no-print mx-auto max-w-6xl w-full px-5 pt-4">
            <div
              role="status"
              className="rounded-xl border border-[#B7D1BE] bg-[#EEF5F0] px-4 py-3 text-[14.5px] text-[#214C2C]"
            >
              {notice}
            </div>
          </div>
        )}

        {/* Page body */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7">{children}</main>

        <footer className="no-print border-t border-[#D9D0BF] bg-[#EFE9DD] py-4 mt-8">
          <div className="mx-auto max-w-6xl px-5 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#6B6358]">
            <span>
              <strong className="font-serif text-[#1F1B16]">
                Sync<span className="text-[#B3261E]">&amp;</span>Solve
              </strong>
              {activeCase ? ` · ${activeCase.name} · Step ${currentStep.num} of ${ROUTE_STEPS.length}` : ""}
            </span>
            <span>Sample logs contain fictional records only.</span>
          </div>
        </footer>
      </div>

      {/* 10-second Undo toast after deleting a case */}
      {undoToast && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-4 rounded-xl border border-[#1F1B16] bg-[#1F1B16] px-4 py-3 text-[14.5px] text-[#FFFFFF] shadow-xl no-print"
        >
          <span>Case deleted.</span>
          <button
            type="button"
            onClick={onUndoDelete}
            className="rounded-md bg-[#E3D3AE] px-3 py-1 text-[13.5px] font-bold text-[#1F1B16] hover:bg-[#D8C596]"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

/** Shared "Next: ..." step button rendered at the bottom of every page */
export function NextStepFooter({ to, label, description }) {
  return (
    <div className="no-print mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[#D9D0BF] pt-6">
      <div className="text-[15px] text-[#6B6358]">{description}</div>
      <Link
        to={to}
        className="inline-flex items-center gap-2 rounded-xl bg-[#1F1B16] px-5 py-3 text-[15px] font-semibold text-[#FFFFFF] transition hover:bg-[#3A332B]"
      >
        <span>Next: {label}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
