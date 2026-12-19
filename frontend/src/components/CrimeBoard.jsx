import React, { useEffect, useMemo, useRef, useState } from "react";
import cytoscape from "cytoscape";
import { GitBranch, Maximize2, Sparkles } from "lucide-react";
import { buildCrimeBoardElements } from "../utils/crimeBoardModel";

const EDGE_LABEL_ZOOM_THRESHOLD = 0.62;
const NODE_LABEL_ZOOM_THRESHOLD = 0.35;

export default function CrimeBoard({
  events,
  anomalies,
  graph,
  selectedEventId,
  onSelectEvent,
  displayTz,
}) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const focusNodeIdRef = useRef(null);

  const [storyMode, setStoryMode] = useState(true);
  const [showProximity, setShowProximity] = useState(false);
  const [minStrength, setMinStrength] = useState(0.7);
  const [focusedHubId, setFocusedHubId] = useState(null);
  const [hoveredTip, setHoveredTip] = useState(null);

  const model = useMemo(
    () =>
      buildCrimeBoardElements({
        events,
        anomalies,
        rawGraphEdges: graph?.edges || [],
        displayTz,
        storyMode,
        showProximity,
        minStrength,
      }),
    [events, anomalies, graph, displayTz, storyMode, showProximity, minStrength]
  );

  // Resolve active focused Cytoscape node id (either a clicked hub OR the pin matching selectedEventId)
  const activeCyNodeId = useMemo(() => {
    if (focusedHubId) return focusedHubId;
    if (selectedEventId && model.eventIdToPinId.has(Number(selectedEventId))) {
      return model.eventIdToPinId.get(Number(selectedEventId));
    }
    return null;
  }, [focusedHubId, selectedEventId, model]);

  useEffect(() => {
    focusNodeIdRef.current = activeCyNodeId;
  }, [activeCyNodeId]);

  const applyZoomAndFocusStyles = (cy) => {
    const zoom = cy.zoom();
    const focusedId = focusNodeIdRef.current;

    const showEdgeLabels = zoom >= EDGE_LABEL_ZOOM_THRESHOLD;
    const showNodeLabels = zoom >= NODE_LABEL_ZOOM_THRESHOLD;

    cy.batch(() => {
      cy.elements().removeClass(
        "active-node neighbor-node dimmed highlighted-edge hide-label force-label"
      );

      if (!showNodeLabels) {
        cy.nodes().addClass("hide-label");
      }
      if (!showEdgeLabels) {
        cy.edges().addClass("hide-label");
      }

      if (focusedId) {
        const target = cy.getElementById(focusedId);
        if (target && !target.empty()) {
          const hood = target.neighborhood();
          cy.elements().addClass("dimmed");
          target.removeClass("dimmed hide-label").addClass("active-node force-label");
          hood.nodes().removeClass("dimmed hide-label").addClass("neighbor-node force-label");
          hood
            .edges()
            .removeClass("dimmed hide-label")
            .addClass("highlighted-edge force-label");
        }
      }
    });
  };

  // Build deterministic Cytoscape preset layout whenever model changes
  useEffect(() => {
    if (!containerRef.current) return;

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements: {
        nodes: model.nodes,
        edges: model.edges,
      },
      layout: {
        name: "preset",
        fit: true,
        padding: 34,
      },
      style: [
        // Entity HUB pins (left column, large round-hexagon badges sized by connected events)
        {
          selector: 'node[nodeKind = "hub"]',
          style: {
            shape: "round-rectangle",
            width: "data(width)",
            height: "data(height)",
            "background-color": "data(bgColor)",
            "border-width": 2.5,
            "border-color": "data(borderColor)",
            label: "data(label)",
            color: "data(textColor)",
            "font-size": 10,
            "font-weight": "bold",
            "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
            "text-wrap": "wrap",
            "text-max-width": 135,
            "text-valign": "center",
            "text-halign": "center",
            "overlay-opacity": 0,
            "z-index": 30,
          },
        },
        // Event pins (compact cards: "HH:MM + 3-word label")
        {
          selector: 'node[nodeKind = "event"]',
          style: {
            shape: "round-rectangle",
            width: 118,
            height: 44,
            "background-color": "data(bgColor)",
            "background-opacity": 0.97,
            "border-width": 2,
            "border-color": "data(borderColor)",
            label: "data(label)",
            color: "data(textColor)",
            "font-size": 9,
            "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
            "text-wrap": "wrap",
            "text-max-width": 108,
            "text-valign": "center",
            "text-halign": "center",
            "overlay-opacity": 0,
            "z-index": 20,
          },
        },
        // Hub-to-event spoke edges
        {
          selector: 'edge[kind = "entity"]',
          style: {
            width: "data(width)",
            "line-color": "data(lineColor)",
            "line-style": "solid",
            opacity: "data(opacity)",
            "curve-style": "bezier",
            "control-point-step-size": 24,
            "target-arrow-shape": "none",
            label: "data(label)",
            "font-size": 8,
            color: "#e2e8f0",
            "text-background-color": "#0d111a",
            "text-background-opacity": 0.88,
            "text-background-padding": 2,
            "text-rotation": "autorotate",
            "z-index": 5,
          },
        },
        // Story Mode red string connecting consecutive pins 1 -> 2 -> ... -> N
        {
          selector: 'edge[kind = "story_path"]',
          style: {
            width: 2.6,
            "line-color": "#ef4444",
            opacity: 0.9,
            "curve-style": "unbundled-bezier",
            "control-point-distances": 18,
            "target-arrow-shape": "triangle",
            "target-arrow-color": "#ef4444",
            "arrow-scale": 0.95,
            label: "data(label)",
            "font-size": 8,
            "font-weight": "bold",
            color: "#fecaca",
            "text-background-color": "#210b0e",
            "text-background-opacity": 0.92,
            "text-background-padding": 2,
            "z-index": 12,
          },
        },
        // Optional time-proximity edges (OFF by default)
        {
          selector: 'edge[kind = "proximity"]',
          style: {
            width: 1.2,
            "line-color": "#94a3b8",
            "line-style": "dashed",
            opacity: 0.48,
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": 7.5,
            color: "#cbd5e1",
            "text-background-color": "#0f141e",
            "text-background-opacity": 0.85,
            "text-background-padding": 2,
            "z-index": 2,
          },
        },
        // Zoom-dependent label hiding
        {
          selector: ".hide-label",
          style: {
            label: "",
          },
        },
        // Focus-on-click styles (fade unrelated nodes/edges to exactly 10% opacity)
        {
          selector: ".dimmed",
          style: {
            opacity: 0.1,
            label: "",
          },
        },
        {
          selector: ".active-node",
          style: {
            "border-color": "#ef4444",
            "border-width": 3.5,
            opacity: 1,
            "z-index": 999,
          },
        },
        {
          selector: ".neighbor-node",
          style: {
            opacity: 1,
            "border-width": 2.8,
            "z-index": 950,
          },
        },
        {
          selector: ".highlighted-edge",
          style: {
            opacity: 1,
            width: 3,
            label: "data(reason)",
            "font-size": 8.5,
            "font-weight": "bold",
            color: "#ffffff",
            "text-background-color": "#1a0e12",
            "text-background-opacity": 0.95,
            "text-background-padding": 2,
            "z-index": 940,
          },
        },
        {
          selector: ".force-label",
          style: {
            label: "data(label)",
          },
        },
        {
          selector: "edge.highlighted-edge.force-label",
          style: {
            label: "data(reason)",
          },
        },
      ],
      minZoom: 0.25,
      maxZoom: 2.6,
    });

    // Click node: focus & sync with Timeline
    cy.on("tap", "node", (evt) => {
      const data = evt.target.data();
      if (data.nodeKind === "hub") {
        setFocusedHubId(data.id);
        onSelectEvent(null);
      } else {
        setFocusedHubId(null);
        onSelectEvent(Number(data.event_id));
      }
    });

    // Click empty space: reset focus & selection
    cy.on("tap", (evt) => {
      if (evt.target === cy) {
        setFocusedHubId(null);
        onSelectEvent(null);
      }
    });

    // Hover tooltips (full description & provenance)
    cy.on("mouseover", "node", (evt) => {
      setHoveredTip(evt.target.data("tooltip"));
    });
    cy.on("mouseout", "node", () => setHoveredTip(null));
    cy.on("mouseover", "edge", (evt) => {
      const d = evt.target.data();
      setHoveredTip(`${d.reason} (strength: ${Math.round((d.strength || 0) * 100)}%)`);
    });
    cy.on("mouseout", "edge", () => setHoveredTip(null));

    // Zoom-dependent labels
    cy.on("zoom", () => applyZoomAndFocusStyles(cy));

    cyRef.current = cy;
    applyZoomAndFocusStyles(cy);

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // Update focus highlighting whenever selectedEventId / focusedHubId changes
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    applyZoomAndFocusStyles(cy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCyNodeId]);

  const handleFit = () => {
    if (cyRef.current) {
      cyRef.current.fit(undefined, 32);
    }
  };

  return (
    <div className="flex h-full flex-col crimeboard-bg">
      {/* Header Row 1: Title + Story Mode Toggle + Stats */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-900/40 bg-[#140e12]/95 px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
          <GitBranch className="h-3.5 w-3.5 text-red-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-red-100">
            Crime-Board
          </h2>
          <span className="font-mono text-[10px] text-red-300/80">
            {model.stats.hubs} hubs · {model.stats.pins} pins · {model.stats.edges} links
          </span>
          {model.stats.collapsedSaved > 0 && (
            <span className="hidden xl:inline rounded bg-noir-800 border border-noir-600 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
              {model.stats.collapsedSaved} repeated collapsed
            </span>
          )}
        </div>

        {/* Story Mode / All Evidence Toggle */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded border border-red-500/40 bg-noir-950 p-0.5 text-[10px] font-semibold">
            <button
              onClick={() => setStoryMode(true)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition ${
                storyMode ? "bg-red-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              Story Mode
            </button>
            <button
              onClick={() => setStoryMode(false)}
              className={`rounded px-2 py-0.5 transition ${
                !storyMode ? "bg-slate-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              All Evidence
            </button>
          </div>

          <button
            onClick={handleFit}
            title="Fit board to view"
            className="rounded p-1 text-slate-400 hover:bg-noir-700 hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Header Row 2: Link-Strength Slider + Proximity Checkbox + Focus Hint */}
      <div className="flex flex-wrap items-center gap-3 border-b border-noir-700/80 bg-[#100d11]/90 px-3 py-1 text-[10px] text-slate-300 shrink-0">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showProximity}
            onChange={(e) => setShowProximity(e.target.checked)}
            className="h-3 w-3 accent-red-500 cursor-pointer"
          />
          <span>Show time-proximity links</span>
        </label>

        <div className="flex items-center gap-2">
          <span className="text-slate-400">
            Link strength ≥ <strong className="font-mono text-red-300">{minStrength.toFixed(2)}</strong>
          </span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={minStrength}
            onChange={(e) => setMinStrength(parseFloat(e.target.value))}
            className="h-1.5 w-20 accent-red-500 cursor-pointer"
          />
        </div>

        {activeCyNodeId && (
          <button
            onClick={() => {
              setFocusedHubId(null);
              onSelectEvent(null);
            }}
            className="ml-auto rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-semibold text-red-200 hover:bg-red-500/25"
          >
            Clear Focus
          </button>
        )}
        {!activeCyNodeId && (
          <span className="ml-auto hidden md:inline font-mono text-[9.5px] text-slate-500">
            x = time ({displayTz}) · y = entity lane · click pin to focus
          </span>
        )}
      </div>

      {/* Cytoscape Canvas */}
      <div className="relative flex-1 min-h-0">
        {model.nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="text-xs text-slate-500">
              Load logs to render hub-and-spoke crime-board &amp; red-string story path
            </p>
          </div>
        )}
        <div ref={containerRef} className="h-full w-full" />

        {/* Full detail hover tooltip */}
        {hoveredTip && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-sm rounded-md border border-red-500/40 bg-[#140e12]/95 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-slate-100 whitespace-pre-wrap shadow-2xl">
            {hoveredTip}
          </div>
        )}

        {/* Compact Legend */}
        <div className="pointer-events-none absolute bottom-2.5 right-2.5 hidden sm:flex items-center gap-3 rounded-md border border-noir-700/80 bg-noir-900/90 px-2.5 py-1 text-[9.5px] font-mono text-slate-400 backdrop-blur">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-sky-400" /> person
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-violet-400" /> ip
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-orange-400" /> device
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-emerald-400" /> loc
          </span>
          {storyMode && (
            <span className="flex items-center gap-1 text-red-300">
              <span className="inline-block h-0.5 w-4 bg-red-500" /> path 1→N
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
