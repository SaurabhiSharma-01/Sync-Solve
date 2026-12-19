export const SOURCE_COLORS = {
  badge_access: { hex: "#38bdf8", bg: "rgba(56, 189, 248, 0.2)", label: "Badge Access" },
  firewall: { hex: "#a78bfa", bg: "rgba(167, 139, 250, 0.2)", label: "Firewall" },
  cctv_events: { hex: "#fb923c", bg: "rgba(251, 146, 60, 0.22)", label: "CCTV Events" },
  auth_syslog: { hex: "#34d399", bg: "rgba(52, 211, 153, 0.2)", label: "Auth Syslog" },
  phone_records: { hex: "#f472b6", bg: "rgba(244, 114, 182, 0.2)", label: "Phone Records" },
};

const FALLBACK_PALETTE = [
  { hex: "#22d3ee", bg: "rgba(34, 211, 238, 0.2)" },
  { hex: "#facc15", bg: "rgba(250, 204, 21, 0.2)" },
  { hex: "#c084fc", bg: "rgba(192, 132, 252, 0.2)" },
  { hex: "#4ade80", bg: "rgba(74, 222, 128, 0.2)" },
  { hex: "#fb7185", bg: "rgba(251, 113, 133, 0.2)" },
];

export function getSourceColor(sourceName = "") {
  if (SOURCE_COLORS[sourceName]) return SOURCE_COLORS[sourceName];
  let hash = 0;
  for (let i = 0; i < sourceName.length; i++) {
    hash = sourceName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const idx = Math.abs(hash) % FALLBACK_PALETTE.length;
  return { ...FALLBACK_PALETTE[idx], label: sourceName };
}

export const TIMEZONE_OPTIONS = [
  { value: "Asia/Kolkata", label: "IST (Asia/Kolkata)" },
  { value: "UTC", label: "UTC" },
  { value: "America/New_York", label: "EST/EDT (New York)" },
  { value: "Europe/London", label: "GMT/BST (London)" },
  { value: "Asia/Singapore", label: "SGT (Singapore)" },
  { value: "Asia/Tokyo", label: "JST (Tokyo)" },
];

export function formatTimestamp(isoUtc, tz = "Asia/Kolkata") {
  if (!isoUtc) return "Unparseable";
  try {
    const d = new Date(isoUtc);
    if (Number.isNaN(d.getTime())) return isoUtc;
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return isoUtc;
  }
}

export function formatShortTime(isoUtc, tz = "Asia/Kolkata") {
  if (!isoUtc) return "--:--:--";
  try {
    const d = new Date(isoUtc);
    if (Number.isNaN(d.getTime())) return isoUtc;
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return isoUtc;
  }
}

export function confidenceBadge(conf = 0) {
  if (conf >= 0.85) return { text: "HIGH", color: "text-emerald-400 border-emerald-500/40 bg-emerald-500/10", bar: "bg-emerald-500" };
  if (conf >= 0.6) return { text: "MEDIUM", color: "text-amber-300 border-amber-500/40 bg-amber-500/10", bar: "bg-amber-400" };
  return { text: "LOW", color: "text-red-400 border-red-500/40 bg-red-500/10", bar: "bg-red-500" };
}

export function hexToRgba(hex, alpha = 0.25) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
