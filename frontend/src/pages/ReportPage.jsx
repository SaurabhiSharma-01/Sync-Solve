import React from "react";
import { Download, FileText } from "lucide-react";
import { api } from "../api";
import { Link } from "../router";
import { casePath, formatNiceTime, getSourceStyle, needsAttention } from "../constants";
import { SourceBadge, SurenessPill } from "../components/Badges";

export default function ReportPage({ caseId, caseName, sources, events, anomalies, displayTz, onReportExported }) {
  const handleDownload = (format) => {
    window.open(api.getReportUrl(caseId, format, displayTz), "_blank", "noopener,noreferrer");
    if (onReportExported) {
      setTimeout(onReportExported, 900);
    }
  };

  if (events.length === 0) {
    return (
      <div className="case-card p-8 text-center">
        <h1 className="font-serif text-2xl font-bold text-[#1F1B16]">No evidence yet. Add your log files to begin.</h1>
        <p className="mt-2 text-[15px] text-[#6B6358]">
          Add files or load demo files on the Evidence page before creating a report.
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

  const unsureCount = events.filter((e) => needsAttention(e)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <div className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6B6358]">
            Step 7 · Report
          </div>
          <h1 className="mt-1 font-serif text-3xl font-bold text-[#1F1B16]">
            Printable case file
          </h1>
          <p className="mt-1 text-[16px] text-[#534B41]">
            Ready to share with teammates, reviewers, or leadership. Keeps every original timestamp alongside the converted time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleDownload("pdf")}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1F1B16] px-5 py-2.5 text-[15px] font-semibold text-[#FFFFFF] hover:bg-[#3A332B]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => handleDownload("html")}
            className="inline-flex items-center gap-2 rounded-xl border border-[#D9D0BF] bg-[#FFFFFF] px-5 py-2.5 text-[15px] font-semibold text-[#1F1B16] hover:bg-[#EAE2D3]"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            Download HTML
          </button>
        </div>
      </div>

      {/* Printable case file preview */}
      <article className="case-card p-6 sm:p-10 space-y-8">
        <header className="flex flex-wrap items-baseline justify-between gap-4 border-b-2 border-[#E3D3AE] pb-4">
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#1F1B16]">
              Sync<span className="text-[#B3261E]">&amp;</span>Solve · Case file
            </h2>
            <p className="text-[14px] text-[#6B6358]">Sync the clocks. Solve the case.</p>
          </div>
          <div className="text-[13px] text-[#6B6358]">
            Case #{caseId} · {caseName} · Times shown in {displayTz}
          </div>
        </header>

        {/* Summary numbers */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] p-3.5">
            <div className="font-serif text-2xl font-bold text-[#1F1B16]">{sources.length}</div>
            <div className="text-[13px] text-[#6B6358]">Source files</div>
          </div>
          <div className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] p-3.5">
            <div className="font-serif text-2xl font-bold text-[#1F1B16]">{events.length}</div>
            <div className="text-[13px] text-[#6B6358]">Events</div>
          </div>
          <div className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] p-3.5">
            <div className="font-serif text-2xl font-bold text-[#B7791F]">{unsureCount}</div>
            <div className="text-[13px] text-[#6B6358]">Times needing attention</div>
          </div>
          <div className="rounded-lg border border-[#EAE2D3] bg-[#FAF7F2] p-3.5">
            <div className="font-serif text-2xl font-bold text-[#B3261E]">{anomalies.length}</div>
            <div className="text-[13px] text-[#6B6358]">Red flags</div>
          </div>
        </section>

        {/* Red flags summary */}
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-bold text-[#1F1B16] border-b border-[#D9D0BF] pb-1">
            Red flags
          </h3>
          {anomalies.length === 0 ? (
            <p className="text-[14.5px] text-[#6B6358]">No red flags found with current clock settings.</p>
          ) : (
            <ul className="space-y-2">
              {anomalies.map((a) => (
                <li
                  key={a.id}
                  className="rounded-lg border border-[#E3B4B0] bg-[#FDF2F1] px-4 py-2.5 text-[14px]"
                >
                  <strong className="text-[#7D1A14]">{a.title}</strong>
                  <p className="text-[#423B32] mt-0.5">{a.description}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Source files list */}
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-bold text-[#1F1B16] border-b border-[#D9D0BF] pb-1">
            Source files and device clock adjustments
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#D9D0BF] bg-[#FAF7F2]">
                  <th className="px-3 py-2 font-semibold">File source</th>
                  <th className="px-3 py-2 font-semibold">Rows</th>
                  <th className="px-3 py-2 font-semibold">Default timezone</th>
                  <th className="px-3 py-2 font-semibold">Clock adjustment</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.id} className="border-b border-[#EAE2D3]">
                    <td className="px-3 py-2 font-medium">{getSourceStyle(s.name).label}</td>
                    <td className="px-3 py-2">{s.event_count}</td>
                    <td className="px-3 py-2">{s.default_tz}</td>
                    <td className="px-3 py-2 raw-log">
                      {Number(s.clock_offset_seconds) > 0 ? "+" : ""}
                      {Math.round(Number(s.clock_offset_seconds || 0))}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Timeline preview table */}
        <section className="space-y-2">
          <h3 className="font-serif text-xl font-bold text-[#1F1B16] border-b border-[#D9D0BF] pb-1">
            Timeline preview (first 25 of {events.length} events)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[#D9D0BF] bg-[#FAF7F2]">
                  <th className="px-3 py-2 font-semibold">Converted time</th>
                  <th className="px-3 py-2 font-semibold">What the file says</th>
                  <th className="px-3 py-2 font-semibold">How sure</th>
                  <th className="px-3 py-2 font-semibold">Source</th>
                  <th className="px-3 py-2 font-semibold">What happened</th>
                </tr>
              </thead>
              <tbody>
                {events.slice(0, 25).map((ev) => (
                  <tr key={ev.id} className="border-b border-[#EAE2D3] align-top">
                    <td className="px-3 py-2 whitespace-nowrap font-medium text-[#1F1B16]">
                      {formatNiceTime(ev.ts_utc_adjusted, displayTz, true)}
                    </td>
                    <td className="px-3 py-2 raw-log text-[12.5px] whitespace-nowrap">
                      {ev.raw_timestamp}
                    </td>
                    <td className="px-3 py-2">
                      <SurenessPill confidence={ev.confidence} flag={ev.flag} />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <SourceBadge sourceName={ev.source_name} />
                    </td>
                    <td className="px-3 py-2 text-[#2C261F]">{ev.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {events.length > 25 && (
            <p className="text-[13px] text-[#6B6358]">
              Download the PDF or HTML report above to see all {events.length} events with every original file and row number.
            </p>
          )}
        </section>

        <footer className="flex items-center justify-between border-t border-[#D9D0BF] pt-4 text-[13px] text-[#6B6358]">
          <span>Sync&amp;Solve · Case file</span>
          <span>Prepared with fictional demonstration logs</span>
        </footer>
      </article>
    </div>
  );
}
