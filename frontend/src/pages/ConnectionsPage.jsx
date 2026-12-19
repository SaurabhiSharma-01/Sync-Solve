import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "../router";
import { casePath } from "../constants";
import CrimeBoard from "../components/CrimeBoard";
import { NextStepFooter } from "../components/Layout";
import HelpTip from "../components/HelpTip";

export default function ConnectionsPage({ caseId, events, anomalies, graph, displayTz }) {
  const [storyMode, setStoryMode] = useState(true);
  const [showProximity, setShowProximity] = useState(false);
  const [minStrength, setMinStrength] = useState(0.7);
  const [selectedNodeInfo, setSelectedNodeInfo] = useState(null);

  if (events.length === 0) {
    return (
      <div className="case-card p-8 text-center">
        <h1 className="font-serif text-2xl font-bold text-[#1F1B16]">No evidence yet. Add your log files to begin.</h1>
        <p className="mt-2 text-[15px] text-[#6B6358]">
          Add files or load demo files on the Evidence page so we can map how everything connects.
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
            Step 5 · Connections
          </div>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
            How the key evidence connects
          </h1>
        </div>

        {/* Toggle: Story | All evidence */}
        <div className="inline-flex rounded-xl border border-[#D9D0BF] bg-[#FFFFFF] p-1">
          <button
            type="button"
            onClick={() => {
              setStoryMode(true);
              setSelectedNodeInfo(null);
            }}
            className={`rounded-lg px-4 py-1.5 text-[14px] font-semibold transition ${
              storyMode ? "bg-[#E3D3AE] text-[#1F1B16]" : "text-[#6B6358] hover:text-[#1F1B16]"
            }`}
          >
            Story
          </button>
          <button
            type="button"
            onClick={() => {
              setStoryMode(false);
              setSelectedNodeInfo(null);
            }}
            className={`rounded-lg px-4 py-1.5 text-[14px] font-semibold transition ${
              !storyMode ? "bg-[#E3D3AE] text-[#1F1B16]" : "text-[#6B6358] hover:text-[#1F1B16]"
            }`}
          >
            All evidence
          </button>
        </div>
      </div>

      {/* Plain "How to read this" strip + simple controls */}
      <div className="case-card flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-[14px]">
        <div className="text-[#2C261F]">
          <strong>How to read this:</strong> Red string = these two are connected in time. Click any pin to see why in plain words.
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 cursor-pointer text-[#1F1B16]">
            <input
              type="checkbox"
              checked={showProximity}
              onChange={(e) => setShowProximity(e.target.checked)}
              className="h-4 w-4 accent-[#B3261E]"
            />
            <span>Show events close in time</span>
            <HelpTip text="Adds dashed lines between events from different files that happened near the same minute, even without a shared person or device." />
          </label>
          <label className="flex items-center gap-2 text-[#534B41]">
            <span>Connection strength</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={minStrength}
              onChange={(e) => setMinStrength(parseFloat(e.target.value))}
              className="w-24 accent-[#1F1B16]"
            />
          </label>
        </div>
      </div>

      {/* Main layout: board + side explanation card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <CrimeBoard
            events={events}
            anomalies={anomalies}
            graph={graph}
            displayTz={displayTz}
            storyMode={storyMode}
            showProximity={showProximity}
            minStrength={minStrength}
            selectedNodeInfo={selectedNodeInfo}
            onSelectNodeInfo={setSelectedNodeInfo}
          />
        </div>

        <aside className="case-card lg:col-span-4 p-5 flex flex-col">
          {!selectedNodeInfo ? (
            <div className="my-auto text-center space-y-2 py-8">
              <h2 className="font-serif text-xl font-semibold text-[#1F1B16]">
                Click any pin on the board
              </h2>
              <p className="text-[14.5px] text-[#6B6358]">
                Every other pin will fade away so you can clearly see who, what, and why this item is connected. Click empty space to reset.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[12px] font-bold uppercase tracking-wider text-[#6B6358]">
                  {selectedNodeInfo.nodeKind === "hub" ? "Key hub" : `Event pin${selectedNodeInfo.storyIndex ? ` #${selectedNodeInfo.storyIndex}` : ""}`}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNodeInfo(null)}
                  className="text-[13px] font-semibold text-[#6B6358] underline hover:text-[#1F1B16]"
                >
                  Clear
                </button>
              </div>

              {selectedNodeInfo.nodeKind === "hub" ? (
                <div>
                  <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">
                    {selectedNodeInfo.hubValue}
                  </h2>
                  <p className="mt-1 text-[15px] text-[#534B41]">
                    {selectedNodeInfo.plainSummary}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[14px] font-semibold text-[#1F1B16]">
                    {selectedNodeInfo.timeFormatted}
                  </div>
                  <p className="text-[15px] leading-snug text-[#1F1B16]">
                    {selectedNodeInfo.description}
                  </p>
                  <div className="text-[13px] text-[#6B6358]">
                    Original record: {selectedNodeInfo.origin}
                  </div>
                  <div className="rounded-lg border border-[#E4CFA0] bg-[#FBF4E4] px-3 py-2 text-[13px] text-[#5C3D0A]">
                    <strong>Why it matters:</strong> {selectedNodeInfo.whyKey}
                  </div>
                </div>
              )}

              <div className="border-t border-[#EAE2D3] pt-3">
                <div className="mb-2 text-[12px] font-bold uppercase tracking-wider text-[#6B6358]">
                  Connected because ({selectedNodeInfo.connections?.length || 0})
                </div>
                <ul className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {(selectedNodeInfo.connections || []).map((c) => (
                    <li
                      key={c.id}
                      className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] px-3 py-2 text-[13.5px]"
                    >
                      <div className="font-semibold text-[#1F1B16]">{c.reason}</div>
                      <div className="text-[#6B6358] truncate">{c.otherLabel}</div>
                    </li>
                  ))}
                </ul>
              </div>

              {selectedNodeInfo.event_id && (
                <Link
                  to={`${casePath(caseId, "timeline")}?event=${selectedNodeInfo.event_id}`}
                  className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1F1B16] bg-[#FFFFFF] px-3 py-2 text-[14px] font-semibold text-[#1F1B16] hover:bg-[#F4EFE6]"
                >
                  <span>Open on Timeline</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </div>
          )}
        </aside>
      </div>

      <NextStepFooter
        to={casePath(caseId, "red-flags")}
        label="Red Flags"
        description="Inspect missing logs and impossible movements flagged across files."
      />
    </div>
  );
}
