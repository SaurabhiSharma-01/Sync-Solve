import React from "react";
import { FolderOpen, Plus } from "lucide-react";

export default function WelcomePage({ onStartFirstCase, onLoadDemoCase, loadingDemo }) {
  return (
    <div className="mx-auto flex min-h-[75vh] max-w-2xl flex-col items-center justify-center text-center px-4">
      <div className="case-card w-full p-8 sm:p-10 space-y-6">
        <div>
          <div className="font-serif text-4xl font-bold tracking-tight text-[#1F1B16]">
            Sync<span className="text-[#B3261E]">&amp;</span>Solve
          </div>
          <p className="mt-1.5 text-[15px] text-[#6B6358]">
            Sync the clocks. Solve the case.
          </p>
        </div>

        <p className="mx-auto max-w-xl text-[17px] leading-relaxed text-[#2C261F]">
          Sync&amp;Solve turns messy logs from different systems into one trustworthy timeline. It converts every timestamp to one clock, tells you how sure it is, lets you fix wrong device clocks, and shows how the evidence connects.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onStartFirstCase}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1F1B16] px-6 py-3 text-[16px] font-semibold text-[#FFFFFF] transition hover:bg-[#3A332B]"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            Start your first case
          </button>

          <button
            type="button"
            onClick={onLoadDemoCase}
            disabled={loadingDemo}
            className="inline-flex items-center gap-2 rounded-xl border border-[#CBB88A] bg-[#E3D3AE] px-6 py-3 text-[16px] font-semibold text-[#1F1B16] transition hover:bg-[#D8C596] disabled:opacity-60"
          >
            <FolderOpen className="h-5 w-5" aria-hidden="true" />
            {loadingDemo ? "Loading demo case..." : "Load demo case"}
          </button>
        </div>

        <p className="text-[13.5px] text-[#6B6358]">
          Each case keeps its own files, device clock adjustments, date choices, and filters separate.
        </p>
      </div>
    </div>
  );
}
