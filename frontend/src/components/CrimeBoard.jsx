import React, { useEffect, useMemo, useRef, useState } from "react";
import cytoscape from "cytoscape";
import { Maximize2 } from "lucide-react";
import { buildCrimeBoardElements } from "../utils/crimeBoardModel";

const EDGE_LABEL_ZOOM = 0.62;
const NODE_LABEL_ZOOM = 0.35;

export default function CrimeBoard({
  events,
  anomalies,
  graph,
  displayTz,
  storyMode,
  showProximity,
  minStrength,
  selectedNodeInfo,
  onSelectNodeInfo,
}) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const activeIdRef = useRef(null);
  const [hoverText, setHoverText] = useState("");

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

  const activeCyId = selectedNodeInfo?.id || null;
  useEffect(() => {
    activeIdRef.current = activeCyId;
  }, [activeCyId]);

  const applyFocusAndZoom = (cy) => {
    const z = cy.zoom();
    const fid = activeIdRef.current;

    cy.batch(() => {
      cy.elements().removeClass("active-node neighbor-node dimmed highlighted-edge hide-label force-label");

      if (z < NODE_LABEL_ZOOM) cy.nodes().addClass("hide-label");
      if (z < EDGE_LABEL_ZOOM) cy.edges().addClass("hide-label");

      if (fid) {
        const target = cy.getElementById(fid);
        if (target && !target.empty()) {
          const hood = target.neighborhood();
          cy.elements().addClass("dimmed");
          target.removeClass("dimmed hide-label").addClass("active-node force-label");
          hood.nodes().removeClass("dimmed hide-label").addClass("neighbor-node force-label");
          hood.edges().removeClass("dimmed hide-label").addClass("highlighted-edge force-label");
        }
      }
    });
  };

  useEffect(() => {
    if (!containerRef.current) return;
    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements: { nodes: model.nodes, edges: model.edges },
      layout: { name: "preset", fit: true, padding: 36 },
      style: [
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
            "font-size": 11,
            "font-weight": "bold",
            "font-family": "Inter, system-ui, sans-serif",
            "text-wrap": "wrap",
            "text-max-width": 140,
            "text-valign": "center",
            "text-halign": "center",
            "overlay-opacity": 0,
            "z-index": 30,
          },
        },
        {
          selector: 'node[nodeKind = "event"]',
          style: {
            shape: "round-rectangle",
            width: 126,
            height: 48,
            "background-color": "data(bgColor)",
            "border-width": 2,
            "border-color": "data(borderColor)",
            label: "data(label)",
            color: "data(textColor)",
            "font-size": 10,
            "font-family": "Inter, system-ui, sans-serif",
            "text-wrap": "wrap",
            "text-max-width": 116,
            "text-valign": "center",
            "text-halign": "center",
            "overlay-opacity": 0,
            "z-index": 20,
          },
        },
        {
          selector: 'edge[kind = "entity"]',
          style: {
            width: 1.5,
            "line-color": "data(lineColor)",
            opacity: 0.45,
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": 8.5,
            color: "#1F1B16",
            "text-background-color": "#FFFFFF",
            "text-background-opacity": 0.92,
            "text-background-padding": 2,
            "text-rotation": "autorotate",
            "z-index": 5,
          },
        },
        {
          selector: 'edge[kind = "story_path"]',
          style: {
            width: 2.5,
            "line-color": "#B3261E",
            opacity: 0.9,
            "curve-style": "unbundled-bezier",
            "control-point-distances": 16,
            "target-arrow-shape": "triangle",
            "target-arrow-color": "#B3261E",
            "arrow-scale": 0.9,
            label: "data(label)",
            "font-size": 8.5,
            "font-weight": "bold",
            color: "#B3261E",
            "text-background-color": "#FFFFFF",
            "text-background-opacity": 0.95,
            "text-background-padding": 2,
            "z-index": 12,
          },
        },
        {
          selector: 'edge[kind = "proximity"]',
          style: {
            width: 1.2,
            "line-color": "#6B6358",
            "line-style": "dashed",
            opacity: 0.45,
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": 8,
            color: "#534B41",
            "text-background-color": "#FFFFFF",
            "text-background-opacity": 0.9,
            "text-background-padding": 2,
          },
        },
        { selector: ".hide-label", style: { label: "" } },
        { selector: ".dimmed", style: { opacity: 0.1, label: "" } },
        { selector: ".active-node", style: { "border-color": "#1F1B16", "border-width": 3.5, opacity: 1, "z-index": 999 } },
        { selector: ".neighbor-node", style: { opacity: 1, "border-width": 2.8, "z-index": 950 } },
        {
          selector: ".highlighted-edge",
          style: {
            opacity: 1,
            width: 2.8,
            label: "data(reason)",
            "font-size": 9,
            "font-weight": "bold",
            color: "#1F1B16",
            "text-background-color": "#E3D3AE",
            "text-background-opacity": 0.98,
            "text-background-padding": 3,
            "z-index": 940,
          },
        },
        { selector: ".force-label", style: { label: "data(label)" } },
        { selector: "edge.highlighted-edge.force-label", style: { label: "data(reason)" } },
      ],
      minZoom: 0.25,
      maxZoom: 2.5,
    });

    cy.on("tap", "node", (evt) => {
      const node = evt.target;
      const data = node.data();
      const connections = [];
      node.connectedEdges().forEach((edge) => {
        const other = edge.source().id() === node.id() ? edge.target() : edge.source();
        connections.push({
          id: edge.id(),
          reason: edge.data("reason"),
          otherLabel: other.data("label").replace(/\n/g, " "),
          otherEventId: other.data("event_id") || null,
        });
      });
      onSelectNodeInfo({ ...data, connections });
    });

    cy.on("tap", (evt) => {
      if (evt.target === cy) onSelectNodeInfo(null);
    });

    cy.on("mouseover", "node", (evt) => {
      const d = evt.target.data();
      setHoverText(
        d.nodeKind === "hub"
          ? d.plainSummary
          : `${d.sourceLabel} · ${d.timeFormatted} — ${d.description}`
      );
    });
    cy.on("mouseout", "node", () => setHoverText(""));
    cy.on("mouseover", "edge", (evt) => setHoverText(evt.target.data("reason")));
    cy.on("mouseout", "edge", () => setHoverText(""));
    cy.on("zoom", () => applyFocusAndZoom(cy));

    cyRef.current = cy;
    applyFocusAndZoom(cy);

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  useEffect(() => {
    if (cyRef.current) applyFocusAndZoom(cyRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCyId]);

  return (
    <div className="relative h-[520px] w-full overflow-hidden rounded-xl border border-[#D9D0BF] pinboard-surface">
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute top-3 left-3 flex items-center gap-2 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF]/95 px-3 py-1.5 text-[12.5px] font-medium text-[#534B41] shadow-sm">
        <span>{model.stats.hubs} key hubs</span>
        <span>·</span>
        <span>{model.stats.pins} event pins</span>
        {model.stats.collapsedSaved > 0 && (
          <>
            <span>·</span>
            <span>{model.stats.collapsedSaved} repeated grouped</span>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => cyRef.current?.fit(undefined, 36)}
        className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-1.5 text-[12.5px] font-semibold text-[#1F1B16] shadow-sm hover:bg-[#F4EFE6]"
      >
        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        Fit board
      </button>

      {hoverText && (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-md rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-2 text-[13px] text-[#1F1B16] shadow-paper">
          {hoverText}
        </div>
      )}
    </div>
  );
}
