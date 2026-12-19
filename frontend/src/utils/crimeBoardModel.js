import { formatShortTime, formatTimestamp, getSourceColor } from "../constants";

export const HUB_TYPE_COLORS = {
  person: { bg: "#0c2233", border: "#38bdf8", text: "#bae6fd", badge: "PERSON" },
  ip: { bg: "#1f1636", border: "#a78bfa", text: "#ddd6fe", badge: "IP" },
  device: { bg: "#2c1d0d", border: "#fb923c", text: "#fed7aa", badge: "DEVICE" },
  location: { bg: "#0c281f", border: "#34d399", text: "#a7f3d0", badge: "LOC" },
};

const ENTITY_LINK_STRENGTH = {
  ip: 0.95,
  device: 0.95,
  person: 0.85,
  location: 0.75,
};

const NOISE_WORDS = new Set([
  "the", "a", "an", "of", "to", "for", "from", "on", "in", "at", "by", "with",
  "and", "or", "is", "was", "are", "were", "allow", "sms", "data", "motion",
  "call_out", "call_in", "wifi_ping", "subject", "employee", "user", "event",
]);

/** Build a crisp 3-word label from a verbose forensic event description. */
export function makeShortLabel(description = "") {
  const cleaned = String(description)
    .replace(/^[A-Z_]+:\s*/, "") // strip leading ACTION:
    .replace(/\([^)]*\)/g, " ")
    .replace(/['"`]/g, "")
    .replace(/[/\\:,;]+/g, " ")
    .trim();

  const words = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 0 && !NOISE_WORDS.has(w.toLowerCase()));

  const chosen = (words.length >= 2 ? words : cleaned.split(/\s+/)).slice(0, 3);
  if (chosen.length === 0) return "Event recorded";
  const text = chosen.join(" ");
  return text.length > 22 ? `${text.slice(0, 21)}…` : text;
}

/** Detect routine repeatable log entries that can collapse into one pin (e.g. "heartbeat x2"). */
function getCollapseKey(ev) {
  const desc = (ev.description || "").toLowerCase();
  if (/\bheartbeat\b/.test(desc)) return `${ev.source_name}::heartbeat`;
  if (/\bhealth\b.*\bcheck\b|\bintegrity check\b/.test(desc)) return `${ev.source_name}::health_check`;
  if (/\bdhcp\b.*\b(lease|release)\b/.test(desc)) return `${ev.source_name}::dhcp`;
  // Generic repeated identical wording ignoring numbers
  const sig = desc
    .replace(/\b\d+(?:\.\d+){3}\b/g, "<ip>")
    .replace(/\b\d+\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim();
  return `${ev.source_name}::${sig}`;
}

function getCollapseDisplayLabel(key, count, fallbackDesc) {
  if (key.endsWith("::heartbeat")) return `heartbeat x${count}`;
  if (key.endsWith("::health_check")) return `health check x${count}`;
  if (key.endsWith("::dhcp")) return `DHCP event x${count}`;
  return `${makeShortLabel(fallbackDesc)} x${count}`;
}

function isDeniedOrTamper(ev) {
  const action = String(ev.raw_record?.action || "").toUpperCase();
  if (action === "DENY" || action === "DENIED" || action === "BLOCK") return true;
  const txt = `${ev.description || ""} ${JSON.stringify(ev.raw_record || {})}`.toLowerCase();
  return /\b(deny|denied|blocked|failed|sigstop|history -c|removed temp|exfiltrat|override|tamper|gap|missing cctv|escort)\b/.test(txt);
}

function isLargeTransfer(ev) {
  const b = Number(ev.raw_record?.bytes || 0);
  return Number.isFinite(b) && b > 10_000_000;
}

function isRoutineRepeatable(ev) {
  const txt = (ev.description || "").toLowerCase();
  return /\b(heartbeat|scheduled nightly|integrity check|dhcp lease|dhcp release)\b/.test(txt);
}

function selectHubEntities(events, maxHubs = 5) {
  const counts = new Map();
  for (const ev of events) {
    const seenInEvent = new Set();
    for (const en of ev.entities || []) {
      const key = `${en.type}:${en.value}`;
      if (seenInEvent.has(key)) continue;
      seenInEvent.add(key);
      if (!counts.has(key)) {
        counts.set(key, { key, type: en.type, value: en.value, count: 0 });
      }
      counts.get(key).count += 1;
    }
  }

  const all = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  if (all.length <= maxHubs) return all;

  // Pick the top hub of each type first so we get a clear forensic mix (person/ip/device/location)
  const picked = [];
  const pickedKeys = new Set();
  for (const t of ["person", "ip", "device", "location"]) {
    const top = all.find((item) => item.type === t && !pickedKeys.has(item.key));
    if (top && picked.length < maxHubs) {
      picked.push(top);
      pickedKeys.add(top.key);
    }
  }
  for (const item of all) {
    if (picked.length >= maxHubs) break;
    if (!pickedKeys.has(item.key)) {
      picked.push(item);
      pickedKeys.add(item.key);
    }
  }
  return picked;
}

function buildStoryScore(ev, anomalyEventIds, hubKeySet) {
  let score = 0;
  const reasons = [];
  if (anomalyEventIds.has(ev.id)) {
    score += 100;
    reasons.push("anomaly");
  }
  if (isDeniedOrTamper(ev)) {
    score += 90;
    reasons.push("denied/tamper");
  }
  if (isLargeTransfer(ev)) {
    score += 85;
    reasons.push(">10MB transfer");
  }
  if (ev.flag === "AMBIGUOUS_DATE") {
    score += 80;
    reasons.push("ambiguous date");
  } else if (ev.confidence < 0.5) {
    score += 60;
    reasons.push("low confidence");
  }
  const matchedHubs = (ev.entities || []).filter((en) => hubKeySet.has(`${en.type}:${en.value}`));
  if (matchedHubs.length >= 2) {
    score += 30 + Math.min(20, matchedHubs.length * 6);
    reasons.push(`${matchedHubs.length} key entities`);
  }
  const desc = (ev.description || "").toLowerCase();
  if (/\b(usb|tar\.gz|mount|unmount|ssh|ids alert|ticket|global|block)\b/.test(desc)) {
    score += 35;
    reasons.push("key milestone");
  }
  return { score, reasons, matchedHubs };
}

function collapseEvents(rawEvents, anomalyEventIds) {
  const groups = new Map();
  const solo = [];

  for (const ev of rawEvents) {
    const protectedEv =
      anomalyEventIds.has(ev.id) ||
      isDeniedOrTamper(ev) ||
      isLargeTransfer(ev) ||
      ev.flag === "AMBIGUOUS_DATE";

    if (protectedEv) {
      solo.push({ primary: ev, members: [ev], collapsedLabel: null });
      continue;
    }

    const key = getCollapseKey(ev);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ev);
  }

  const out = [...solo];
  for (const [key, list] of groups.entries()) {
    if (list.length === 1) {
      out.push({ primary: list[0], members: list, collapsedLabel: null });
    } else {
      // Collapse repeated identical entries into a single pin (e.g. "heartbeat x2")
      const sorted = [...list].sort((a, b) => (a.ts_utc_adjusted || "").localeCompare(b.ts_utc_adjusted || ""));
      out.push({
        primary: sorted[0],
        members: sorted,
        collapsedLabel: getCollapseDisplayLabel(key, sorted.length, sorted[0].description),
      });
    }
  }

  return out;
}

/**
 * Deterministically build a readable Hub-and-Spoke Crime-Board model for Cytoscape.
 * Never alters the backend DB schema.
 */
export function buildCrimeBoardElements({
  events = [],
  anomalies = [],
  rawGraphEdges = [],
  displayTz = "Asia/Kolkata",
  storyMode = true,
  showProximity = false,
  minStrength = 0.7,
}) {
  if (!events.length) {
    return {
      nodes: [],
      edges: [],
      eventIdToPinId: new Map(),
      stats: { pins: 0, hubs: 0, edges: 0, storyCount: 0, collapsedSaved: 0 },
    };
  }

  const anomalyEventIds = new Set();
  for (const a of anomalies || []) {
    if (a.event_id) anomalyEventIds.add(Number(a.event_id));
    for (const rid of a.related_event_ids || []) {
      anomalyEventIds.add(Number(rid));
    }
  }

  // 1. Choose clear entity hubs (strictly 5 in Story Mode, up to 8 in All Evidence)
  const maxHubs = storyMode ? 5 : 8;
  const hubs = selectHubEntities(events, maxHubs);
  const hubKeySet = new Set(hubs.map((h) => h.key));

  // 2. Collapse repeated events (e.g. heartbeats / DHCP leases)
  const collapsed = collapseEvents(events, anomalyEventIds);
  const collapsedSaved = events.length - collapsed.length;

  // 3. Filter for Story Mode (< 25 pins) or keep all collapsed pins in All Evidence
  let activePins = collapsed.map((entry) => {
    const ev = entry.primary;
    const { score, reasons, matchedHubs } = buildStoryScore(ev, anomalyEventIds, hubKeySet);
    const isRoutine = isRoutineRepeatable(ev) && entry.members.length > 1;
    // Always preserve collapsed routine heartbeat summaries as a single pin in Story Mode
    const finalScore = isRoutine ? Math.max(score, 42) : score;
    return {
      ...entry,
      ev,
      score: finalScore,
      reasons: isRoutine && !reasons.includes("collapsed") ? ["collapsed routine", ...reasons] : reasons,
      matchedHubs,
      isAnomaly: entry.members.some((m) => anomalyEventIds.has(m.id)),
      isKey:
        anomalyEventIds.has(ev.id) ||
        isDeniedOrTamper(ev) ||
        isLargeTransfer(ev) ||
        ev.flag === "AMBIGUOUS_DATE" ||
        ev.confidence < 0.5 ||
        matchedHubs.length >= 2 ||
        isRoutine,
    };
  });

  if (storyMode) {
    const keyCandidates = activePins.filter((p) => p.isKey);
    keyCandidates.sort((a, b) => b.score - a.score || (a.ev.ts_utc_adjusted || "").localeCompare(b.ev.ts_utc_adjusted || ""));
    // Keep strictly < 25 pins (cap at 18 key pins + 5 hubs = 23 total pins)
    const MAX_STORY_PINS = 18;
    activePins = keyCandidates.slice(0, MAX_STORY_PINS);
    // Guarantee deterministic chronological order for story numbering 1..N
    activePins.sort((a, b) => (a.ev.ts_utc_adjusted || "").localeCompare(b.ev.ts_utc_adjusted || ""));
  } else {
    activePins.sort((a, b) => (a.ev.ts_utc_adjusted || "").localeCompare(b.ev.ts_utc_adjusted || ""));
  }

  // Compute median incident timestamp to isolate month-away AMBIGUOUS_DATE outliers cleanly
  const validMs = activePins
    .filter((p) => p.ev.ts_utc_adjusted && p.ev.flag !== "AMBIGUOUS_DATE")
    .map((p) => new Date(p.ev.ts_utc_adjusted).getTime())
    .sort((a, b) => a - b);

  const minMainMs = validMs.length ? validMs[0] : Date.now();
  const maxMainMs = validMs.length ? validMs[validMs.length - 1] : minMainMs + 3600_000;
  const mainSpanMs = Math.max(maxMainMs - minMainMs, 15 * 60 * 1000);
  const medianMs = validMs.length ? validMs[Math.floor(validMs.length / 2)] : minMainMs;

  // Deterministic canvas geometry (zero random force layout!)
  const HUB_X = 95;
  const X_AMBIGUOUS = 285;
  const X_START = 435;
  const X_END = storyMode ? 1540 : 2150;
  const LANE_HEIGHT = 128;

  // Build entity hub nodes (left column, evenly spaced swim-lanes)
  const hubNodes = hubs.map((h, idx) => {
    const style = HUB_TYPE_COLORS[h.type] || HUB_TYPE_COLORS.person;
    const w = Math.min(148, Math.max(106, 92 + h.count * 1.4));
    const hPx = Math.min(54, Math.max(40, 34 + h.count * 0.45));
    const y = idx * LANE_HEIGHT + 60;
    return {
      data: {
        id: `hub:${h.key}`,
        nodeKind: "hub",
        hubKey: h.key,
        hubType: h.type,
        hubValue: h.value,
        count: h.count,
        label: `${style.badge}: ${h.value}\n(${h.count} events)`,
        tooltip: `${h.type.toUpperCase()} HUB: ${h.value} — connected to ${h.count} events`,
        bgColor: style.bg,
        borderColor: style.border,
        textColor: style.text,
        width: w,
        height: hPx,
        laneIndex: idx,
      },
      position: { x: HUB_X, y },
    };
  });

  // Track placed card positions per lane to prevent overlaps deterministically
  const placedPositions = [];
  const laneByHubKey = new Map(hubs.map((h, idx) => [h.key, idx]));

  const eventNodes = [];
  const eventIdToPinId = new Map();
  const hubEdges = [];
  const storyEdges = [];

  let ambCounter = 0;

  activePins.forEach((pin, index) => {
    const ev = pin.ev;
    const pinId = `pin:${ev.id}`;
    pin.members.forEach((m) => eventIdToPinId.set(m.id, pinId));

    const tsMs = ev.ts_utc_adjusted ? new Date(ev.ts_utc_adjusted).getTime() : medianMs;
    const isOutlierDate = ev.flag === "AMBIGUOUS_DATE" || Math.abs(tsMs - medianMs) > 24 * 3600 * 1000;

    // X coordinate = time (adjusted UTC); month-away ambiguous pins sit in a clean left gutter
    let x;
    if (isOutlierDate) {
      x = X_AMBIGUOUS;
    } else {
      const ratio = Math.max(0, Math.min(1, (tsMs - minMainMs) / mainSpanMs));
      x = X_START + ratio * (X_END - X_START);
    }

    // Y coordinate = swim-lane of primary connected hub (ip/device/person/location)
    const primaryHub = [...pin.matchedHubs].sort((a, b) => {
      const order = { device: 0, ip: 1, location: 2, person: 3 };
      return (order[a.type] ?? 9) - (order[b.type] ?? 9);
    })[0];

    const baseLane = primaryHub ? (laneByHubKey.get(`${primaryHub.type}:${primaryHub.value}`) ?? 0) : index % Math.max(1, hubs.length);
    let y = isOutlierDate ? ambCounter++ * 95 + 80 : baseLane * LANE_HEIGHT + 60;

    // Deterministic anti-overlap stagger
    let attempts = 0;
    while (
      attempts < 10 &&
      placedPositions.some((pos) => Math.abs(pos.x - x) < 126 && Math.abs(pos.y - y) < 56)
    ) {
      attempts += 1;
      const dir = attempts % 2 === 1 ? 1 : -1;
      const step = Math.ceil(attempts / 2) * 58;
      y = (isOutlierDate ? (ambCounter - 1) * 95 + 80 : baseLane * LANE_HEIGHT + 60) + dir * step;
    }
    placedPositions.push({ x, y });

    const col = getSourceColor(ev.source_name);
    const isAmb = ev.flag === "AMBIGUOUS_DATE" || ev.flag === "AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT";
    const hhmm = formatShortTime(ev.ts_utc_adjusted, displayTz).slice(0, 5);
    const shortWords = pin.collapsedLabel || makeShortLabel(ev.description);
    const storyNum = storyMode ? `#${index + 1} ` : "";
    const iconPrefix = isAmb ? "⚠ " : pin.isAnomaly ? "❗ " : "";

    eventNodes.push({
      data: {
        id: pinId,
        nodeKind: "event",
        event_id: ev.id,
        event_ids: pin.members.map((m) => m.id),
        storyIndex: storyMode ? index + 1 : null,
        source_name: ev.source_name,
        label: `${storyNum}${iconPrefix}${hhmm}\n${shortWords}`,
        tooltip: [
          `${storyMode ? `#${index + 1} ` : ""}[${ev.source_name}] ${formatTimestamp(ev.ts_utc_adjusted, displayTz)} (${displayTz})`,
          ev.description,
          `Confidence: ${Math.round(ev.confidence * 100)}% (${ev.flag})`,
          `Origin: ${ev.source_file} : row ${ev.source_row}`,
          pin.members.length > 1 ? `Collapsed ${pin.members.length} similar events` : "",
          pin.reasons.length ? `Key reason: ${pin.reasons.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        bgColor: isAmb ? "#2b200c" : pin.isAnomaly ? "#2e1217" : "#151c28",
        borderColor: isAmb ? "#f59e0b" : pin.isAnomaly ? "#ef4444" : col.hex,
        textColor: "#f8fafc",
        isAnomaly: pin.isAnomaly,
        isAmbiguous: isAmb,
        isCollapsed: pin.members.length > 1,
        confidence: ev.confidence,
        flag: ev.flag,
      },
      position: { x, y },
    });

    // Hub-and-spoke edges: one edge per event-entity pair for active hubs
    const seenEdgeHubs = new Set();
    for (const en of ev.entities || []) {
      const hKey = `${en.type}:${en.value}`;
      if (!hubKeySet.has(hKey) || seenEdgeHubs.has(hKey)) continue;
      seenEdgeHubs.add(hKey);
      const strength = ENTITY_LINK_STRENGTH[en.type] ?? 0.75;
      if (strength < minStrength) continue;
      hubEdges.push({
        data: {
          id: `ent:${pinId}->${hKey}`,
          source: `hub:${hKey}`,
          target: pinId,
          kind: "entity",
          label: en.value,
          reason: `${en.type}: ${en.value}`,
          strength,
          lineColor: HUB_TYPE_COLORS[en.type]?.border || "#94a3b8",
          width: strength >= 0.9 ? 1.8 : 1.3,
          lineStyle: "solid",
          opacity: 0.42,
        },
      });
    }

    // Story Mode red string connecting consecutive pins 1 -> 2 -> ... -> N
    if (storyMode && index > 0) {
      const prevPinId = `pin:${activePins[index - 1].ev.id}`;
      storyEdges.push({
        data: {
          id: `story:${prevPinId}->${pinId}`,
          source: prevPinId,
          target: pinId,
          kind: "story_path",
          label: `${index}→${index + 1}`,
          reason: `Crime path step #${index} → #${index + 1}`,
          strength: 1.0,
          lineColor: "#ef4444",
          width: 2.5,
          lineStyle: "solid",
          opacity: 0.85,
        },
      });
    }
  });

  // Optional event-to-event time-proximity edges (OFF by default!)
  const proximityEdges = [];
  if (showProximity) {
    const seenPairs = new Set();
    for (const e of rawGraphEdges || []) {
      if (Number(e.strength) >= 0.7) continue; // only time-proximity edges
      const pinA = eventIdToPinId.get(Number(e.source));
      const pinB = eventIdToPinId.get(Number(e.target));
      if (!pinA || !pinB || pinA === pinB) continue;
      const pairKey = pinA < pinB ? `${pinA}|${pinB}` : `${pinB}|${pinA}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      proximityEdges.push({
        data: {
          id: `prox:${pairKey}`,
          source: pinA,
          target: pinB,
          kind: "proximity",
          label: e.reason,
          reason: e.reason,
          strength: Number(e.strength),
          lineColor: "#94a3b8",
          width: 1.1,
          lineStyle: "dashed",
          opacity: 0.5,
        },
      });
    }
  }

  const allNodes = [...hubNodes, ...eventNodes];
  const allEdges = [...hubEdges, ...storyEdges, ...proximityEdges];

  return {
    nodes: allNodes,
    edges: allEdges,
    eventIdToPinId,
    stats: {
      pins: eventNodes.length,
      hubs: hubNodes.length,
      edges: allEdges.length,
      storyCount: storyMode ? eventNodes.length : 0,
      collapsedSaved,
    },
  };
}
