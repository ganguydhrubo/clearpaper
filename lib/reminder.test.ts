import { describe, expect, it } from "vitest";
import { cleanExplanation, cleanFacts, finalRisk, isoDate } from "./pipeline";
import { buildReminderIcs, buildShareText } from "./reminder";
import { allowRequest, parseImageDataUrl } from "./guard";
import { parseJsonObject, planAttempts, stripThinking } from "./ai";

describe("buildReminderIcs", () => {
  it("makes an all-day entry on the last date with two alerts", () => {
    const ics = buildReminderIcs("2026-12-31", "Pay bill, now", "Rs 1,846", new Date("2026-12-12T10:00:00Z"));
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101");
    expect(ics).toContain("SUMMARY:Pay bill\\, now");
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
  });
});

describe("isoDate", () => {
  it("accepts real dates only", () => {
    expect(isoDate("2026-12-24")).toBe("2026-12-24");
    expect(isoDate("2026-02-31")).toBe("");
    expect(isoDate("24-12-2026")).toBe("");
    expect(isoDate(null)).toBe("");
  });
});

describe("cleaners", () => {
  it("turns a messy model answer into safe facts", () => {
    const facts = cleanFacts({
      is_document: true,
      doc_type: "Bill",
      transcript: "x".repeat(9000),
      contact_points: [{ kind: "url", value: "a.in" }, { kind: "fax", value: "1" }, "junk", null],
      dates: [{ label: "Due", iso: "2026-13-40" }, {}],
      amounts: "not a list",
      legibility: "blurry",
    });
    expect(facts.transcript.length).toBe(6000);
    expect(facts.contactPoints).toEqual([{ kind: "url", value: "a.in" }]);
    expect(facts.dates).toEqual([{ label: "Due", iso: "" }]);
    expect(facts.amounts).toEqual([]);
    expect(facts.legibility).toBe("good");
  });

  it("defaults an unknown risk level to safe and keeps action steps", () => {
    const e = cleanExplanation({ risk_level: "maybe", actions: ["Pay online", { text: "Keep receipt", by: "today" }, { by: "x" }] });
    expect(e.riskLevel).toBe("safe");
    expect(e.actions).toEqual([
      { text: "Pay online", by: "" },
      { text: "Keep receipt", by: "today" },
    ]);
  });
});

describe("parseJsonObject", () => {
  it("reads JSON inside a code fence", () => {
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("rejects answers with no object", () => {
    expect(() => parseJsonObject("sorry")).toThrow();
    expect(() => parseJsonObject("[1,2]")).toThrow();
  });
});

describe("stripThinking", () => {
  it("removes reasoning blocks, closed or cut off", () => {
    expect(stripThinking('<think>plan {x}</think>\n{"a":1}')).toBe('{"a":1}');
    expect(stripThinking('half a thought</think> Answer')).toBe("Answer");
    expect(stripThinking("Plain answer")).toBe("Plain answer");
  });
});

describe("guard", () => {
  it("accepts small images only in allowed types", () => {
    expect(parseImageDataUrl("data:image/jpeg;base64,AAAA")).toEqual({ mimeType: "image/jpeg", base64: "AAAA" });
    expect(parseImageDataUrl("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(parseImageDataUrl("data:text/html;base64,AAAA")).toBeNull();
    expect(parseImageDataUrl("https://example.com/a.jpg")).toBeNull();
    expect(parseImageDataUrl("data:image/png;base64," + "A".repeat(6 * 1024 * 1024))).toBeNull();
  });

  it("limits requests inside the time window and frees them after it", () => {
    const key = "test-" + Math.random();
    expect(allowRequest(key, 2, 1000)).toBe(true);
    expect(allowRequest(key, 2, 2000)).toBe(true);
    expect(allowRequest(key, 2, 3000)).toBe(false);
    expect(allowRequest(key, 2, 3000 + 11 * 60 * 1000)).toBe(true);
  });
});

describe("buildShareText", () => {
  it("includes steps and warnings for a risky paper", () => {
    const text = buildShareText({
      facts: cleanFacts({ doc_type: "Bank KYC message", transcript: "t" }),
      signals: [],
      explanation: cleanExplanation({
        summary: "This looks like a fraud message.",
        actions: [{ text: "Do not click the link" }],
        risk_reasons: ["The website is not the bank's site"],
        risk_level: "danger",
      }),
      risk: "danger",
      lang: "en",
      tookMs: 1,
    });
    expect(text).toContain("🚨 Bank KYC message");
    expect(text).toContain("1. Do not click the link");
    expect(text).toContain("• The website is not the bank's site");
  });
});

describe("finalRisk", () => {
  const sign = (weight: number) => ({ id: "x", title: "t", evidence: "e", weight });
  it("never goes below the rules", () => {
    expect(finalRisk([sign(5)], "safe")).toBe("danger");
    expect(finalRisk([sign(2)], "safe")).toBe("careful");
  });
  it("does not let the AI alone call a paper a fraud", () => {
    expect(finalRisk([], "danger")).toBe("careful");
    expect(finalRisk([], "safe")).toBe("safe");
  });
  it("lets the AI raise the level when the rules found something", () => {
    expect(finalRisk([sign(2)], "danger")).toBe("danger");
  });
});

describe("planAttempts", () => {
  const both = { GEMINI_API_KEY: "g", GROQ_API_KEY: "q" };
  it("reads photos with Gemini first and writes text with Groq first", () => {
    expect(planAttempts(true, both).map((a) => a.provider)).toEqual(["gemini", "groq"]);
    expect(planAttempts(false, both).map((a) => a.provider)).toEqual(["groq", "gemini", "groq"]);
  });
  it("skips a provider that has no key", () => {
    expect(planAttempts(true, { GROQ_API_KEY: "q" }).map((a) => a.provider)).toEqual(["groq"]);
    expect(planAttempts(false, {})).toEqual([]);
  });
  it("keeps the whole chain inside the 60 second request limit", () => {
    const total = (image: boolean) => planAttempts(image, both).reduce((sum, a) => sum + a.timeoutMs, 0);
    expect(total(true) + total(false)).toBeLessThan(60_000);
  });
});
