import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { ROUTE_STEPS } from "../constants";

export function NewCaseDialog({ open, onClose, onCreate }) {
  const [name, setName] = useState("Untitled case");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setName("Untitled case");
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreate(name.trim() || "Untitled case");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create new case"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B16]/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="case-card w-full max-w-md p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">New case</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg border border-[#D9D0BF] p-1.5 text-[#534B41] hover:bg-[#F4EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="new-case-name" className="block mb-1.5 text-[14px] font-semibold text-[#1F1B16]">
              Case name
            </label>
            <input
              ref={inputRef}
              id="new-case-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Untitled case"
              className="w-full rounded-lg border border-[#D9D0BF] bg-[#FAF7F2] px-3 py-2.5 text-[15px] text-[#1F1B16]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-4 py-2 text-[14px] font-medium text-[#1F1B16] hover:bg-[#F4EFE6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#1F1B16] px-4 py-2 text-[14px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B] disabled:opacity-60"
            >
              {busy ? "Creating..." : "Create case"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeleteCaseDialog({ targetCase, onClose, onConfirm }) {
  if (!targetCase) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Delete case"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B16]/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="case-card w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">Delete this case?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg border border-[#D9D0BF] p-1.5 text-[#534B41] hover:bg-[#F4EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-[15px] text-[#423B32]">
          <strong>{targetCase.name}</strong> and its files will be removed. You will have 10 seconds to undo after confirming.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-4 py-2 text-[14px] font-medium text-[#1F1B16] hover:bg-[#F4EFE6]"
          >
            Keep case
          </button>
          <button
            type="button"
            onClick={() => onConfirm(targetCase)}
            className="rounded-lg bg-[#B3261E] px-4 py-2 text-[14px] font-semibold text-[#FFFFFF] hover:bg-[#8E1D17]"
          >
            Delete case
          </button>
        </div>
      </div>
    </div>
  );
}

export function HelpDialog({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="How the 7 steps work"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B16]/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="case-card w-full max-w-xl max-h-[85vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-[#D9D0BF] pb-3">
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">
              How Sync<span className="text-[#B3261E]">&amp;</span>Solve works
            </h2>
            <p className="text-[14px] text-[#6B6358]">A simple 7-step guide from messy files to a clear report.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="rounded-lg border border-[#D9D0BF] p-1.5 text-[#534B41] hover:bg-[#F4EFE6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="space-y-2.5">
          {ROUTE_STEPS.map((step) => (
            <li
              key={step.slug}
              className="flex items-start gap-3 rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] px-3.5 py-2.5"
            >
              <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1F1B16] text-[12px] font-bold text-[#FFFFFF]">
                {step.num}
              </span>
              <div>
                <div className="font-semibold text-[15px] text-[#1F1B16]">{step.label}</div>
                <p className="text-[14px] text-[#534B41]">{step.help}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="rounded-lg border border-[#E4CFA0] bg-[#FBF4E4] px-3.5 py-2.5 text-[13.5px] text-[#5C3D0A]">
          <strong>Keyboard shortcuts:</strong> Press <kbd className="rounded border border-[#CBB88A] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[12px]">Ctrl+K</kbd> (or <kbd className="rounded border border-[#CBB88A] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[12px]">Cmd+K</kbd>) to search cases. Press <kbd className="rounded border border-[#CBB88A] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[12px]">Esc</kbd> to close any dialog or drawer.
        </div>
      </div>
    </div>
  );
}
