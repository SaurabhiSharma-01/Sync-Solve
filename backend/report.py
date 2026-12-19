"""Case file report exporter for Sync&Solve (printable HTML and PDF via reportlab)."""

from __future__ import annotations

import html
import io
from datetime import datetime, timezone
from typing import Any

from normalizer import resolve_tz


def _format_in_tz(iso_str: str | None, tz_name: str) -> str:
    if not iso_str:
        return "Could not read"
    try:
        dt = datetime.fromisoformat(iso_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        tz_obj, _ = resolve_tz(tz_name)
        return dt.astimezone(tz_obj).strftime("%a %d %b %Y, %I:%M:%S %p")
    except ValueError:
        return iso_str


def _sureness_label(conf: float) -> tuple[str, str]:
    if conf >= 0.85:
        return "High", "#2F6B3F"
    if conf >= 0.60:
        return "Fairly sure", "#B7791F"
    return "Unsure", "#B3261E"


def build_html_report(
    events: list[dict[str, Any]],
    sources: list[dict[str, Any]],
    anomalies: list[dict[str, Any]],
    display_tz: str = "Asia/Kolkata",
) -> str:
    """Generate a warm, printable HTML case file report for Sync&Solve."""
    generated = datetime.now(timezone.utc).strftime("%a %d %b %Y, %H:%M UTC")

    source_rows = "".join(
        f"""
        <tr>
          <td><strong>{html.escape(str(s['name']))}</strong></td>
          <td>{html.escape(str(s['type']))}</td>
          <td>{html.escape(str(s['default_tz']))}</td>
          <td class="mono">{float(s['clock_offset_seconds']):+.0f}s</td>
        </tr>
        """
        for s in sources
    )

    anomaly_items = "".join(
        f"""
        <div class="flag">
          <strong>{html.escape(a['title'])}</strong>
          <p>{html.escape(a['description'])}</p>
        </div>
        """
        for a in anomalies
    ) or "<p class='muted'>No red flags found with current settings.</p>"

    event_rows = []
    for ev in events:
        conf = float(ev.get("confidence", 0.0))
        sure_text, sure_color = _sureness_label(conf)
        local_time = _format_in_tz(ev.get("ts_utc_adjusted"), display_tz)
        utc_time = _format_in_tz(ev.get("ts_utc_adjusted"), "UTC")
        event_rows.append(
            f"""
            <tr>
              <td class="nowrap"><strong>{html.escape(local_time)}</strong><br/><span class="muted">{html.escape(utc_time)} UTC</span></td>
              <td class="mono">{html.escape(str(ev.get('raw_timestamp', '')))}</td>
              <td><span class="pill" style="border-color:{sure_color};color:{sure_color}">{sure_text}</span><br/><span class="muted">{conf * 100:.0f}%</span></td>
              <td><strong>{html.escape(str(ev.get('source_name', '')))}</strong><br/><span class="mono muted">{html.escape(str(ev.get('source_file', '')))} : row {ev.get('source_row', '')}</span></td>
              <td>{html.escape(str(ev.get('description', '')))}</td>
            </tr>
            """
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Sync&amp;Solve · Case file</title>
<style>
  body {{ font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 32px; color: #1F1B16; background: #F4EFE6; line-height: 1.5; }}
  .sheet {{ max-width: 1080px; margin: 0 auto; background: #FFFFFF; border: 1px solid #D9D0BF; border-radius: 12px; padding: 32px; }}
  header {{ border-bottom: 2px solid #E3D3AE; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; }}
  h1 {{ font-family: "Source Serif 4", Georgia, serif; margin: 0; font-size: 26px; letter-spacing: -0.01em; }}
  h1 .amp {{ color: #B3261E; }}
  h2 {{ font-family: "Source Serif 4", Georgia, serif; margin: 28px 0 10px 0; font-size: 18px; border-bottom: 1px solid #D9D0BF; padding-bottom: 4px; }}
  .meta {{ color: #6B6358; font-size: 13px; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }}
  th, td {{ border: 1px solid #D9D0BF; padding: 8px 10px; text-align: left; vertical-align: top; }}
  th {{ background: #F4EFE6; font-weight: 600; color: #1F1B16; }}
  .mono {{ font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }}
  .nowrap {{ white-space: nowrap; }}
  .muted {{ color: #6B6358; font-size: 11px; }}
  .pill {{ display: inline-block; border: 1px solid; padding: 1px 8px; border-radius: 999px; font-weight: 600; font-size: 11px; background: #FFFFFF; }}
  .flag {{ border: 1px solid #D9D0BF; border-left: 4px solid #B3261E; background: #FDF7F6; padding: 10px 14px; margin: 8px 0; border-radius: 6px; font-size: 13px; }}
  .flag p {{ margin: 4px 0 0 0; color: #4A433B; }}
  .summary {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }}
  .kpi {{ background: #F4EFE6; border: 1px solid #D9D0BF; border-radius: 8px; padding: 12px 14px; }}
  .kpi strong {{ display: block; font-family: "Source Serif 4", Georgia, serif; font-size: 24px; color: #1F1B16; }}
  .kpi span {{ font-size: 12px; color: #6B6358; }}
  footer {{ margin-top: 32px; padding-top: 12px; border-top: 1px solid #D9D0BF; font-size: 12px; color: #6B6358; display: flex; justify-content: space-between; }}
  @media print {{ body {{ background: #FFFFFF; margin: 0; }} .sheet {{ border: none; padding: 12px; }} }}
</style>
</head>
<body>
  <div class="sheet">
    <header>
      <div>
        <h1>Sync<span class="amp">&amp;</span>Solve · Case file</h1>
        <div class="meta">Sync the clocks. Solve the case.</div>
      </div>
      <div class="meta">Prepared: {html.escape(generated)} · Timezone: {html.escape(display_tz)}</div>
    </header>

    <div class="summary">
      <div class="kpi"><strong>{len(sources)}</strong><span>Files imported</span></div>
      <div class="kpi"><strong>{len(events)}</strong><span>Events on timeline</span></div>
      <div class="kpi"><strong>{sum(1 for e in events if float(e.get('confidence', 0)) < 0.85)}</strong><span>Times we're unsure about</span></div>
      <div class="kpi"><strong>{len(anomalies)}</strong><span>Red flags</span></div>
    </div>

    <h2>Red flags</h2>
    {anomaly_items}

    <h2>Source files and device clock adjustments</h2>
    <table>
      <thead><tr><th>File source</th><th>Type</th><th>Default timezone</th><th>Device clock adjustment</th></tr></thead>
      <tbody>{source_rows}</tbody>
    </table>

    <h2>Timeline (with original records)</h2>
    <table>
      <thead>
        <tr>
          <th>Converted time ({html.escape(display_tz)})</th>
          <th>What the file says</th>
          <th>How sure we are</th>
          <th>Original file &amp; row</th>
          <th>What happened</th>
        </tr>
      </thead>
      <tbody>{''.join(event_rows)}</tbody>
    </table>

    <footer>
      <span>Sync&amp;Solve · Case file</span>
      <span>Mock case data for demonstration</span>
    </footer>
  </div>
</body>
</html>"""


def build_pdf_report(
    events: list[dict[str, Any]],
    sources: list[dict[str, Any]],
    anomalies: list[dict[str, Any]],
    display_tz: str = "Asia/Kolkata",
) -> bytes:
    """Generate a clean landscape PDF case file report for Sync&Solve."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    def _draw_chrome(canvas, doc_obj):
        canvas.saveState()
        width, height = landscape(A4)
        canvas.setFont("Times-Bold", 9)
        canvas.setFillColor(colors.HexColor("#1F1B16"))
        canvas.drawString(24, height - 16, "Sync&Solve · Case file")
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#6B6358"))
        canvas.drawRightString(width - 24, height - 16, f"Timezone: {display_tz}")
        canvas.drawString(24, 14, "Sync&Solve · Case file")
        canvas.drawRightString(width - 24, 14, f"Page {doc_obj.page}")
        canvas.restoreState()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=24,
        rightMargin=24,
        topMargin=32,
        bottomMargin=28,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("ss_title", parent=styles["Title"], fontName="Times-Bold", textColor=colors.HexColor("#1F1B16"), fontSize=18)
    head_style = ParagraphStyle("ss_head", parent=styles["Normal"], fontSize=7.5, leading=9, textColor=colors.HexColor("#1F1B16"), fontName="Helvetica-Bold")
    cell_style = ParagraphStyle("ss_cell", parent=styles["Normal"], fontSize=7.5, leading=9.5, textColor=colors.HexColor("#1F1B16"))

    story = [
        Paragraph("Sync&amp;Solve · Case file", title_style),
        Paragraph(
            f"Sync the clocks. Solve the case. — Prepared {datetime.now(timezone.utc).strftime('%d %b %Y, %H:%M UTC')} "
            f"| Files: {len(sources)} | Events: {len(events)} | Red flags: {len(anomalies)}",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]

    if anomalies:
        story.append(Paragraph("Red flags", styles["Heading2"]))
        for a in anomalies:
            story.append(
                Paragraph(
                    f"<b>{html.escape(a['title'])}</b> — {html.escape(a['description'])}",
                    cell_style,
                )
            )
            story.append(Spacer(1, 3))
        story.append(Spacer(1, 8))

    if sources:
        story.append(Paragraph("Source files and device clocks", styles["Heading2"]))
        src_data = [["Source", "Type", "Default timezone", "Clock adjustment"]]
        for s in sources:
            src_data.append([s["name"], s["type"], s["default_tz"], f"{float(s['clock_offset_seconds']):+.0f}s"])
        t_src = Table(src_data, colWidths=[180, 110, 130, 110])
        t_src.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E3D3AE")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#1F1B16")),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D9D0BF")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F4EFE6")]),
                ]
            )
        )
        story.append(t_src)
        story.append(Spacer(1, 10))

    story.append(Paragraph("Timeline (original vs converted times)", styles["Heading2"]))
    data = [
        [
            Paragraph(f"Converted ({html.escape(display_tz)})", head_style),
            Paragraph("What the file says", head_style),
            Paragraph("How sure", head_style),
            Paragraph("Original file : row", head_style),
            Paragraph("What happened", head_style),
        ]
    ]
    for ev in events:
        sure_text, _ = _sureness_label(float(ev.get("confidence", 0.0)))
        data.append(
            [
                Paragraph(html.escape(_format_in_tz(ev.get("ts_utc_adjusted"), display_tz)), cell_style),
                Paragraph(html.escape(str(ev.get("raw_timestamp", ""))), cell_style),
                Paragraph(sure_text, cell_style),
                Paragraph(html.escape(f"{ev.get('source_file', '')} : row {ev.get('source_row', '')}"), cell_style),
                Paragraph(html.escape(str(ev.get("description", ""))), cell_style),
            ]
        )

    tbl = Table(data, colWidths=[125, 115, 70, 125, 355], repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E3D3AE")),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D9D0BF")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAF7F2")]),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(tbl)
    doc.build(story, onFirstPage=_draw_chrome, onLaterPages=_draw_chrome)
    return buf.getvalue()
