// API client targeting FastAPI backend directly (CORS enabled) with env override
export const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) message = data.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return res.text();
}

export function buildFilterQuery(filters = {}) {
  const params = new URLSearchParams();
  if (filters.source) params.set("source", filters.source);
  if (filters.entity) params.set("entity", filters.entity);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.min_confidence !== undefined && filters.min_confidence !== null && filters.min_confidence > 0) {
    params.set("min_confidence", String(filters.min_confidence));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const api = {
  health: () => request("/health"),
  loadDemo: () => request("/demo/load", { method: "POST" }),
  resetAll: () => request("/reset", { method: "DELETE" }),
  getSources: () => request("/sources"),
  getEntities: () => request("/entities"),
  getEvents: (filters) => request(`/events${buildFilterQuery(filters)}`),
  getEventDetail: (id) => request(`/events/${id}`),
  getGraph: (filters) => request(`/graph${buildFilterQuery(filters)}`),
  getAnomalies: (gapMinutes = 10, conflictMinutes = 3) =>
    request(`/anomalies?gap_minutes=${gapMinutes}&conflict_minutes=${conflictMinutes}`),
  setSourceOffset: (sourceId, clock_offset_seconds, window_minutes) =>
    request(`/sources/${sourceId}/offset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clock_offset_seconds: Number(clock_offset_seconds),
        window_minutes: window_minutes !== undefined ? Number(window_minutes) : undefined,
      }),
    }),
  suggestOffset: (sourceId) => request(`/sources/${sourceId}/suggest-offset`),
  recorrelate: (window_minutes) =>
    request("/correlate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ window_minutes: Number(window_minutes) }),
    }),
  uploadLog: (file, source_type, default_timezone, source_name) => {
    const form = new FormData();
    form.append("file", file);
    form.append("source_type", source_type);
    form.append("default_timezone", default_timezone);
    if (source_name) form.append("source_name", source_name);
    return request("/upload", { method: "POST", body: form });
  },
  getReportUrl: (format = "html", tz = "Asia/Kolkata") =>
    `${API_BASE}/report?format=${encodeURIComponent(format)}&tz=${encodeURIComponent(tz)}`,
};
