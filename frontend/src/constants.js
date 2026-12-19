// Muted, accessible light-theme palette: olive, brick, slate, mustard, plum
// Always paired with a text label — never relies on color alone.
export const SOURCE_STYLES = {
  badge_access: {
    label: "Badge access",
    color: "#556B2F",
    bg: "#EEF2E6",
    border: "#B6C49B",
    family: "olive",
  },
  firewall: {
    label: "Firewall log",
    color: "#3B556E",
    bg: "#EAF0F5",
    border: "#A4BACF",
    family: "slate",
  },
  cctv_events: {
    label: "Security camera",
    color: "#8E3B2E",
    bg: "#F8ECEA",
    border: "#D9B0A9",
    family: "brick",
  },
  auth_syslog: {
    label: "System login log",
    color: "#7E5F10",
    bg: "#F7F1DF",
    border: "#DEC88E",
    family: "mustard",
  },
  phone_records: {
    label: "Phone records",
    color: "#6A3D5C",
    bg: "#F4ECF1",
    border: "#D1B3C7",
    family: "plum",
  },
};

const FALLBACK_STYLES = [
  { color: "#556B2F", bg: "#EEF2E6", border: "#B6C49B" },
  { color: "#3B556E", bg: "#EAF0F5", border: "#A4BACF" },
  { color: "#8E3B2E", bg: "#F8ECEA", border: "#D9B0A9" },
  { color: "#7E5F10", bg: "#F7F1DF", border: "#DEC88E" },
  { color: "#6A3D5C", bg: "#F4ECF1", border: "#D1B3C7" },
];

export function getSourceStyle(sourceName = "") {
  if (SOURCE_STYLES[sourceName]) return SOURCE_STYLES[sourceName];
  let hash = 0;
  for (let i = 0; i < sourceName.length; i++) {
    hash = sourceName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const base = FALLBACK_STYLES[Math.abs(hash) % FALLBACK_STYLES.length];
  return {
    ...base,
    label: sourceName.replaceAll("_", " ") || "Uploaded log",
  };
}

export const TIMEZONE_OPTIONS = [
  { value: "Asia/Kolkata", label: "IST (India)" },
  { value: "UTC", label: "UTC (World clock)" },
  { value: "America/New_York", label: "New York" },
  { value: "Europe/London", label: "London" },
  { value: "Asia/Singapore", label: "Singapore" },
  { value: "Asia/Tokyo", label: "Tokyo" },
];

export const ROUTE_STEPS = [
  { num: 1, slug: "summary", label: "Case Summary", title: "Case Summary", help: "Plain-English overview, headline numbers, and top items to review." },
  { num: 2, slug: "evidence", label: "Evidence", title: "Evidence", help: "See imported files, inspect original rows, and add new CSV or JSON logs." },
  { num: 3, slug: "fix-times", label: "Fix the Times", title: "Fix the Times", help: "Resolve unsure dates and align device clocks that ran fast or slow." },
  { num: 4, slug: "timeline", label: "Timeline", title: "Timeline", help: "Read every event in order by hour or switch to the horizontal chart view." },
  { num: 5, slug: "connections", label: "Connections", title: "Connections", help: "View numbered key moments linked by red string to people, devices, and places." },
  { num: 6, slug: "red-flags", label: "Red Flags", title: "Red Flags", help: "Review missing logs in continuous feeds and impossible movements." },
  { num: 7, slug: "report", label: "Report", title: "Report", help: "Preview the printable case file and download PDF or HTML copies." },
];

export const CASE_STATUS_META = {
  empty: { label: "Empty", color: "#575046", bg: "#F4EFE6", border: "#D9D0BF" },
  in_review: { label: "In review", color: "#8A5A0F", bg: "#FBF4E4", border: "#E4CFA0" },
  report_ready: { label: "Report ready", color: "#2F6B3F", bg: "#EEF5F0", border: "#B7D1BE" },
};

export function parseCaseRoute(pathname = "/") {
  const m = pathname.match(/^\/case\/(\d+)(?:\/([a-z-]+))?\/?$/i);
  if (!m) return { caseId: null, slug: null };
  const caseId = Number(m[1]);
  const rawSlug = (m[2] || "summary").toLowerCase();
  const valid = ROUTE_STEPS.some((s) => s.slug === rawSlug);
  return { caseId, slug: valid ? rawSlug : "summary" };
}

export function casePath(caseId, slug = "summary") {
  return `/case/${caseId}/${slug}`;
}

export function formatRelativeOpened(isoUtc) {
  if (!isoUtc) return "Never opened";
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return "Recently";
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  return `${days}d ago`;
}

export function getCaseDateGroup(isoUtc) {
  if (!isoUtc) return "Earlier";
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return "Earlier";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  const t = d.getTime();
  if (t >= startToday) return "Today";
  if (t >= startYesterday) return "Yesterday";
  return "Earlier";
}

/** Plain-English format: "Sat 14 Mar, 10:05 PM" */
export function formatNiceTime(isoUtc, tz = "Asia/Kolkata", includeSeconds = false) {
  if (!isoUtc) return "Could not read time";
  try {
    const d = new Date(isoUtc);
    if (Number.isNaN(d.getTime())) return isoUtc;
    const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short" }).format(d);
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric" }).format(d);
    const month = new Intl.DateTimeFormat("en-GB", { timeZone: tz, month: "short" }).format(d);
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      second: includeSeconds ? "2-digit" : undefined,
      hour12: true,
    }).format(d);
    return `${weekday} ${day} ${month}, ${time}`;
  } catch {
    return isoUtc;
  }
}

export function formatTimeOnly(isoUtc, tz = "Asia/Kolkata") {
  if (!isoUtc) return "--:--";
  try {
    const d = new Date(isoUtc);
    if (Number.isNaN(d.getTime())) return isoUtc;
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return isoUtc;
  }
}

export function formatHourGroup(isoUtc, tz = "Asia/Kolkata") {
  if (!isoUtc) return "Unplaced time";
  try {
    const d = new Date(isoUtc);
    if (Number.isNaN(d.getTime())) return "Unplaced time";
    const dayLabel = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(d);
    const hourLabel = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      hour12: true,
    }).format(d);
    return `${dayLabel} · Around ${hourLabel}`;
  } catch {
    return "Unplaced time";
  }
}

/** Plain-English certainty label (never shows raw decimals in the main UI) */
export function getSureness(confidence = 0, flag = "OK") {
  const pct = Math.round(Number(confidence || 0) * 100);
  if (flag === "AMBIGUOUS_DATE") {
    return {
      label: "Unsure",
      color: "#B3261E",
      bg: "#FDF2F1",
      border: "#E3B4B0",
      tooltip: `Could mean two different dates (${pct}% exact score)`,
    };
  }
  if (confidence >= 0.85) {
    return {
      label: "High",
      color: "#2F6B3F",
      bg: "#EEF5F0",
      border: "#B7D1BE",
      tooltip: `Exact date, time, and timezone found (${pct}% score)`,
    };
  }
  if (confidence >= 0.6) {
    return {
      label: "Fairly sure",
      color: "#8A5A0F",
      bg: "#FBF4E4",
      border: "#E4CFA0",
      tooltip: `Date is clear, though one detail like timezone was assumed (${pct}% score)`,
    };
  }
  return {
    label: "Unsure",
    color: "#B3261E",
    bg: "#FDF2F1",
    border: "#E3B4B0",
    tooltip: `Important detail missing or could mean two things (${pct}% score)`,
  };
}

/** Plain-English one-line reason explaining why a timestamp needs attention */
export function getPlainTimeReason(ev) {
  switch (ev.flag) {
    case "AMBIGUOUS_DATE":
      return "Could mean two things: day and month are both 12 or less, so please pick the right date.";
    case "AMBIGUOUS_DATE_RESOLVED_BY_CONTEXT":
      return "Could have meant two dates, so we matched it against the rest of the case file.";
    case "ASSUMED_YEAR": {
      const m = String(ev.interpretation || "").match(/(20\d{2})/);
      const yr = m ? m[1] : "2026";
      return `No year in the file, so we assumed ${yr} and the file's timezone.`;
    }
    case "ASSUMED_TIMEZONE":
      return `No timezone written in the file, so we assumed ${ev.source_default_tz || "the default timezone"}.`;
    case "EPOCH_MS":
      return "Written as a computer number in milliseconds, converted to a normal clock time.";
    case "RESOLVED_BY_USER":
      return "Date confirmed by the reviewer.";
    case "INVALID_TIMESTAMP":
      return "This timestamp could not be read automatically. Please check the original record.";
    default:
      return "Full date, time, and timezone were written clearly in the file.";
  }
}

export function needsAttention(ev) {
  return ev.flag === "AMBIGUOUS_DATE" || ev.flag === "ASSUMED_YEAR" || ev.flag === "INVALID_TIMESTAMP" || Number(ev.confidence) < 0.6;
}

/** Short label for an ambiguous date alternative button, e.g. "4 March" or "3 April" */
export function formatCandidateDay(isoUtc, tz = "Asia/Kolkata") {
  try {
    const d = new Date(isoUtc);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      day: "numeric",
      month: "long",
    }).format(d);
  } catch {
    return isoUtc;
  }
}

/** Relative human hint compared to nearest previous event or reference event */
export function formatRelativeHint(targetIso, refIso, refLabel = "the previous event") {
  if (!targetIso || !refIso) return null;
  const diffSec = Math.round((new Date(targetIso).getTime() - new Date(refIso).getTime()) / 1000);
  if (!Number.isFinite(diffSec) || diffSec === 0) return null;
  const abs = Math.abs(diffSec);
  if (abs > 3600 * 6) return null;
  const dir = diffSec > 0 ? "after" : "before";
  if (abs < 60) {
    return `${abs} ${abs === 1 ? "second" : "seconds"} ${dir} ${refLabel}`;
  }
  const mins = Math.round(abs / 60);
  return `${mins} ${mins === 1 ? "minute" : "minutes"} ${dir} ${refLabel}`;
}
