import type { ExplainResult } from "./types";

function compact(iso: string): string {
  return iso.replace(/-/g, "");
}

function nextDay(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function escapeIcs(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** An all-day calendar entry on the last date, with alerts 3 days and 1 day before. */
export function buildReminderIcs(deadlineIso: string, title: string, details: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ClearPaper//Reminder//EN",
    "BEGIN:VEVENT",
    `UID:${stamp}-${compact(deadlineIso)}@clearpaper`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(deadlineIso)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(deadlineIso))}`,
    `SUMMARY:${escapeIcs(title)}`,
    `DESCRIPTION:${escapeIcs(details)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(title)}`,
    "TRIGGER:-P3D",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(title)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

const RISK_MARK = { safe: "✅", careful: "⚠️", danger: "🚨" } as const;

/** Plain text a reader can forward to family on WhatsApp. */
export function buildShareText(result: ExplainResult): string {
  const e = result.explanation;
  const lines = [`${RISK_MARK[result.risk]} ${result.facts.docType || "Paper"}`, "", e.summary];
  if (e.amount) lines.push("", `₹ ${e.amount}`);
  if (e.deadlineIso) lines.push(`📅 ${e.deadlineLabel ? e.deadlineLabel + ": " : ""}${e.deadlineIso}`);
  if (e.actions.length) {
    lines.push("");
    e.actions.forEach((a, i) => lines.push(`${i + 1}. ${a.text}${a.by ? ` (${a.by})` : ""}`));
  }
  if (e.riskReasons.length && result.risk !== "safe") {
    lines.push("");
    e.riskReasons.forEach((r) => lines.push(`• ${r}`));
  }
  lines.push("", "— ClearPaper");
  return lines.join("\n");
}
