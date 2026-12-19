export const API = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
export const API_UNAVAILABLE_MESSAGE =
  "Can't reach the server. It may be waking up, please wait a minute and try again.";

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, options);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(API_UNAVAILABLE_MESSAGE);
    }
    throw error;
  }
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

  // Case management
  listCases: () => request("/cases"),
  createCase: (name = "Untitled case", display_tz = "Asia/Kolkata") =>
    request("/cases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, display_tz }),
    }),
  getCase: (caseId) => request(`/cases/${caseId}`),
  updateCase: (caseId, patch) =>
    request(`/cases/${caseId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  duplicateCase: (caseId) =>
    request(`/cases/${caseId}/duplicate`, { method: "POST" }),
  deleteCase: (caseId) =>
    request(`/cases/${caseId}`, { method: "DELETE" }),
  restoreCase: (caseId) =>
    request(`/cases/${caseId}/restore`, { method: "POST" }),

  // Case-scoped forensic endpoints
  loadDemo: (caseId) => request(`/cases/${caseId}/demo/load`, { method: "POST" }),
  resetCase: (caseId) => request(`/cases/${caseId}/reset`, { method: "DELETE" }),
  getSources: (caseId) => request(`/cases/${caseId}/sources`),
  getEntities: (caseId) => request(`/cases/${caseId}/entities`),
  getEvents: (caseId, filters) => request(`/cases/${caseId}/events${buildFilterQuery(filters)}`),
  getEventDetail: (caseId, id) => request(`/cases/${caseId}/events/${id}`),
  getGraph: (caseId, filters) => request(`/cases/${caseId}/graph${buildFilterQuery(filters)}`),
  getAnomalies: (caseId, gapMinutes = 10, conflictMinutes = 3) =>
    request(`/cases/${caseId}/anomalies?gap_minutes=${gapMinutes}&conflict_minutes=${conflictMinutes}`),
  setSourceOffset: (caseId, sourceId, clock_offset_seconds, window_minutes) =>
    request(`/cases/${caseId}/sources/${sourceId}/offset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clock_offset_seconds: Number(clock_offset_seconds),
        window_minutes: window_minutes !== undefined ? Number(window_minutes) : undefined,
      }),
    }),
  suggestOffset: (caseId, sourceId) =>
    request(`/cases/${caseId}/sources/${sourceId}/suggest-offset`),
  recorrelate: (caseId, window_minutes) =>
    request(`/cases/${caseId}/correlate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ window_minutes: Number(window_minutes) }),
    }),
  resolveDate: (caseId, eventId, ts_utc, label) =>
    request(`/cases/${caseId}/events/${eventId}/resolve-date`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ts_utc, label }),
    }),
  uploadLog: (caseId, file, source_type, default_timezone, source_name) => {
    const form = new FormData();
    form.append("file", file);
    form.append("source_type", source_type);
    form.append("default_timezone", default_timezone);
    if (source_name) form.append("source_name", source_name);
    return request(`/cases/${caseId}/upload`, { method: "POST", body: form });
  },
  getReportUrl: (caseId, format = "html", tz = "Asia/Kolkata") =>
    `${API}/cases/${caseId}/report?format=${encodeURIComponent(format)}&tz=${encodeURIComponent(tz)}`,
};
