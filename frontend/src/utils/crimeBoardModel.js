import { formatNiceTime, formatTimeOnly, getSourceStyle } from "../constants";

// Muted light-theme hub colors (no neon, no dark backgrounds)
export const HUB_TYPE_COLORS = {
  person: { bg: "#EEF2E6", border: "#556B2F", text: "#1F1B16", badge: "PERSON" },
  ip: { bg: "#EAF0F5", border: "#3B556E", text: "#1F1B16", badge: "IP" },
  device: { bg: "#F7F1DF", border: "#7E5F10", text: "#1F1B16", badge: "DEVICE" },
  location: { bg: "#F4ECF1", border: "#6A3D5C", text: "#1F1B16", badge: "PLACE" },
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

export function makeShortLabel(description = "") {
  const cleaned = String(description)
    .replace(/^[A-Z_]+:\s*/, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/['"`]/g, "")
    .replace(/[/\\:,;]+/g, " ")
    .trim();

  const words = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 0 && !NOISE_WORDS.has(w.toLowerCase()));

  const chosen = (words.length >= 2 ? words : cleaned.split(/\s+/)).slice(0, 3);
  if (!chosen.length) return "Event";
  const text = chosen.join(" ");
  return text.length > 22 ? `${text.slice(0, 21)}…` : text;
}

function getCollapseKey(ev) {
  const desc = (ev.description || "").toLowerCase();
  if (/\bheartbeat\b/.test(desc)) return `${ev.source_name}::heartbeat`;
  if (/\bhealth\b.*\bcheck\b|\bintegrity check\b/.test(desc)) return `${ev.source_name}::health_check`;
  if (/\bdhcp\b.*\b(lease|release)\b/.test(desc)) return `${ev.source_name}::dhcp`;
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
  if (key.endsWith("::dhcp")) return `network check x${count}`;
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
    const seen = new Set();
    for (const en of ev.entities || []) {
      const key = `${en.type}:${en.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!counts.has(key)) counts.set(key, { key, type: en.type, value: en.value, count: 0 });
      counts.get(key).count += 1;
    }
  }
  const all = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  if (all.length <= maxHubs) return all;

  const picked = [];
  const pickedKeys = new Set();
  for (const t of ["person", "ip", "device", "location"]) {
    const top = all.find((i) => i.type === t && !pickedKeys.has(i.key));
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
    reasons.push("Red flag");
  }
  if (isDeniedOrTamper(ev)) {
    score += 90;
    reasons.push("Blocked or tampering clue");
  }
  if (isLargeTransfer(ev)) {
    score += 85;
    reasons.push("Large file transfer");
  }
  if (ev.flag === "AMBIGUOUS_DATE") {
    score += 80;
    reasons.push("Date could mean two things");
  } else if (ev.confidence < 0.5) {
    score += 60;
    reasons.push("Time detail missing");
  }
  const matchedHubs = (ev.entities || []).filter((en) => hubKeySet.has(`${en.type}:${en.value}`));
  if (matchedHubs.length >= 2) {
    score += 30 + Math.min(20, matchedHubs.length * 6);
    reasons.push(`Mentions ${matchedHubs.length} key people, devices or places`);
  }
  const desc = (ev.description || "").toLowerCase();
  if (/\b(usb|tar\.gz|mount|unmount|ssh|ids alert|ticket|block)\b/.test(desc)) {
    score += 35;
    reasons.push("Key moment");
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
      stats: { pins: 0, hubs: 0, edges: 0, collapsedSaved: 0 },
    };
  }

  const anomalyEventIds = new Set();
  for (const a of anomalies || []) {
    if (a.event_id) anomalyEventIds.add(Number(a.event_id));
    for (const rid of a.related_event_ids || []) anomalyEventIds.add(Number(rid));
  }

  const maxHubs = storyMode ? 5 : 8;
  const hubs = selectHubEntities(events, maxHubs);
  const hubKeySet = new Set(hubs.map((h) => h.key));

  const collapsed = collapseEvents(events, anomalyEventIds);
  const collapsedSaved = events.length - collapsed.length;

  let activePins = collapsed.map((entry) => {
    const ev = entry.primary;
    const { score, reasons, matchedHubs } = buildStoryScore(ev, anomalyEventIds, hubKeySet);
    const isRoutine = isRoutineRepeatable(ev) && entry.members.length > 1;
    return {
      ...entry,
      ev,
      score: isRoutine ? Math.max(score, 42) : score,
      reasons: isRoutine ? ["Repeated routine records grouped", ...reasons] : reasons,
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
    keyCandidates.sort(
      (a, b) => b.score - a.score || (a.ev.ts_utc_adjusted || "").localeCompare(b.ev.ts_utc_adjusted || "")
    );
    // Keep strictly under 25 total pins (18 story pins + 5 hubs = 23 pins)
    activePins = keyCandidates.slice(0, 18);
  }
  activePins.sort((a, b) => (a.ev.ts_utc_adjusted || "").localeCompare(b.ev.ts_utc_adjusted || ""));

  const validMs = activePins
    .filter((p) => p.ev.ts_utc_adjusted && p.ev.flag !== "AMBIGUOUS_DATE")
    .map((p) => new Date(p.ev.ts_utc_adjusted).getTime())
    .sort((a, b) => a - b);

  const minMainMs = validMs.length ? validMs[0] : Date.now();
  const maxMainMs = validMs.length ? validMs[validMs.length - 1] : minMainMs + 3600_000;
  const mainSpanMs = Math.max(maxMainMs - minMainMs, 15 * 60 * 1000);
  const medianMs = validMs.length ? validMs[Math.floor(validMs.length / 2)] : minMainMs;

  const HUB_X = 95;
  const X_AMBIGUOUS = 295;
  const X_START = 460;
  const X_END = storyMode ? 1560 : 2160;
  const LANE_HEIGHT = 132;

  const hubNodes = hubs.map((h, idx) => {
    const style = HUB_TYPE_COLORS[h.type] || HUB_TYPE_COLORS.person;
    const width = Math.min(156, Math.max(114, 96 + h.count * 1.4));
    const height = Math.min(58, Math.max(44, 38 + h.count * 0.45));
    return {
      data: {
        id: `hub:${h.key}`,
        nodeKind: "hub",
        hubKey: h.key,
        hubType: h.type,
        hubValue: h.value,
        count: h.count,
        label: `${style.badge}: ${h.value}\n(${h.count} events)`,
        plainSummary: `${h.value} is mentioned in ${h.count} records across this case.`,
        bgColor: style.bg,
        borderColor: style.border,
        textColor: style.text,
        width,
        height,
      },
      position: { x: HUB_X, y: idx * LANE_HEIGHT + 70 },
    };
  });

  const laneByHubKey = new Map(hubs.map((h, idx) => [h.key, idx]));
  const placedPositions = [];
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

    let x;
    if (isOutlierDate) {
      x = X_AMBIGUOUS;
    } else {
      const ratio = Math.max(0, Math.min(1, (tsMs - minMainMs) / mainSpanMs));
      x = X_START + ratio * (X_END - X_START);
    }

    const primaryHub = [...pin.matchedHubs].sort((a, b) => {
      const order = { device: 0, ip: 1, location: 2, person: 3 };
      return (order[a.type] ?? 9) - (order[b.type] ?? 9);
    })[0];

    const baseLane = primaryHub ? (laneByHubKey.get(`${primaryHub.type}:${primaryHub.value}`) ?? 0) : index % Math.max(1, hubs.length);
    let y = isOutlierDate ? ambCounter++ * 96 + 85 : baseLane * LANE_HEIGHT + 70;

    let attempts = 0;
    while (
      attempts < 10 &&
      placedPositions.some((pos) => Math.abs(pos.x - x) < 132 && Math.abs(pos.y - y) < 58)
    ) {
      attempts += 1;
      const dir = attempts % 2 === 1 ? 1 : -1;
      y = (isOutlierDate ? (ambCounter - 1) * 96 + 85 : baseLane * LANE_HEIGHT + 70) + dir * Math.ceil(attempts / 2) * 60;
    }
    placedPositions.push({ x, y });

    const st = getSourceStyle(ev.source_name);
    const isAmb = ev.flag === "AMBIGUOUS_DATE";
    const timeLabel = formatTimeOnly(ev.ts_utc_adjusted, displayTz);
    const shortWords = pin.collapsedLabel || makeShortLabel(ev.description);
    const storyPrefix = storyMode ? `${index + 1}. ` : "";

    eventNodes.push({
      data: {
        id: pinId,
        nodeKind: "event",
        event_id: ev.id,
        storyIndex: storyMode ? index + 1 : null,
        source_name: ev.source_name,
        sourceLabel: st.label,
        timeFormatted: formatNiceTime(ev.ts_utc_adjusted, displayTz, true),
        description: ev.description,
        whyKey: pin.reasons.join(" · ") || "Connected to key people, devices, or places",
        origin: `${ev.source_file}, row ${ev.source_row}`,
        label: `${storyPrefix}${timeLabel}\n${shortWords}`,
        bgColor: isAmb ? "#FBF4E4" : pin.isAnomaly ? "#FDF2F1" : "#FFFFFF",
        borderColor: isAmb ? "#B7791F" : pin.isAnomaly ? "#B3261E" : st.color,
        textColor: "#1F1B16",
        isAnomaly: pin.isAnomaly,
        isAmbiguous: isAmb,
        collapsedCount: pin.members.length,
      },
      position: { x, y },
    });

    const seenHubs = new Set();
    for (const en of ev.entities || []) {
      const hKey = `${en.type}:${en.value}`;
      if (!hubKeySet.has(hKey) || seenHubs.has(hKey)) continue;
      seenHubs.add(hKey);
      const strength = ENTITY_LINK_STRENGTH[en.type] ?? 0.75;
      if (strength < minStrength) continue;
      const typeWord = en.type === "ip" ? "IP" : en.type === "location" ? "place" : en.type;
      hubEdges.push({
        data: {
          id: `ent:${pinId}->${hKey}`,
          source: `hub:${hKey}`,
          target: pinId,
          kind: "entity",
          label: en.value,
          reason: `Both mention ${typeWord} ${en.value}`,
          strength,
          lineColor: HUB_TYPE_COLORS[en.type]?.border || "#6B6358",
        },
      });
    }

    if (storyMode && index > 0) {
      const prevPinId = `pin:${activePins[index - 1].ev.id}`;
      storyEdges.push({
        data: {
          id: `story:${prevPinId}->${pinId}`,
          source: prevPinId,
          target: pinId,
          kind: "story_path",
          label: `${index}→${index + 1}`,
          reason: `Happened right after step ${index} in the story`,
          strength: 1.0,
          lineColor: "#B3261E",
        },
      });
    }
  });

  const proximityEdges = [];
  if (showProximity) {
    const seenPairs = new Set();
    for (const e of rawGraphEdges || []) {
      if (Number(e.strength) >= 0.7) continue;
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
          label: "Close in time",
          reason: "Occurred close together in time across two files",
          strength: Number(e.strength),
          lineColor: "#6B6358",
        },
      });
    }
  }

  return {
    nodes: [...hubNodes, ...eventNodes],
    edges: [...hubEdges, ...storyEdges, ...proximityEdges],
    eventIdToPinId,
    stats: {
      pins: eventNodes.length,
      hubs: hubNodes.length,
      edges: hubEdges.length + storyEdges.length + proximityEdges.length,
      collapsedSaved,
    },
  };
}
