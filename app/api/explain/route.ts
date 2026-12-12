import { hasModelKey, ModelError } from "@/lib/ai";
import { allowRequest, parseImageDataUrl, visitorKey } from "@/lib/guard";
import { findLanguage } from "@/lib/languages";
import { cleanFacts, readDocument, runPipeline } from "@/lib/pipeline";
import type { ExplainResult, Facts } from "@/lib/types";

export const maxDuration = 60;

/**
 * The four built-in sample papers are the same for every visitor, so their
 * results are kept in memory. The server loads the sample image itself, so a
 * visitor cannot put anything else into this cache. Real uploads are never kept.
 */
const SAMPLE_IDS = ["bill", "tax", "kyc", "job"];
const sampleFacts = new Map<string, Facts>();
const sampleResults = new Map<string, ExplainResult>();

async function loadSampleImage(id: string, request: Request) {
  const res = await fetch(new URL(`/samples/${id}.jpg`, request.url));
  if (!res.ok) throw new ModelError("The sample paper could not be loaded", 502);
  return { mimeType: "image/jpeg", base64: Buffer.from(await res.arrayBuffer()).toString("base64") };
}

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** The browser sends facts back in our own shape when the reader only changes language. */
function factsFromClient(value: unknown): Facts | null {
  if (!value || typeof value !== "object") return null;
  const f = value as Record<string, unknown>;
  return cleanFacts({
    is_document: f.isDocument,
    doc_type: f.docType,
    sender: f.sender,
    doc_language: f.docLanguage,
    transcript: f.transcript,
    amounts: f.amounts,
    dates: f.dates,
    reference_numbers: f.referenceNumbers,
    contact_points: f.contactPoints,
    requested_actions: f.requestedActions,
    legibility: f.legibility,
  });
}

export async function POST(request: Request) {
  if (!hasModelKey()) return fail(503, "no_key", "The AI key is not set on the server yet.");

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_request", "The request could not be read.");
  }

  const language = findLanguage(body.lang);
  const sampleId = SAMPLE_IDS.find((id) => id === body.sample);
  if (sampleId) {
    const saved = sampleResults.get(`${sampleId}:${language.code}`);
    if (saved) return Response.json(saved, { headers: { "cache-control": "no-store" } });
  }

  if (!allowRequest(visitorKey(request), 15)) {
    return fail(429, "too_many", "Too many papers in a short time. Please try again after a few minutes.");
  }

  if (sampleId) {
    try {
      let facts = sampleFacts.get(sampleId);
      if (!facts) {
        facts = await readDocument({ image: await loadSampleImage(sampleId, request) });
        if (facts.transcript) sampleFacts.set(sampleId, facts);
      }
      const result = await runPipeline({ facts }, language);
      sampleResults.set(`${sampleId}:${language.code}`, result);
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      const status = error instanceof ModelError ? error.status : 500;
      if (status === 429) return fail(429, "ai_busy", "The AI service is busy right now. Please try again in a minute.");
      return fail(502, "ai_failed", "The AI service did not answer properly. Please try again.");
    }
  }
  const facts = factsFromClient(body.facts);
  const image = parseImageDataUrl(body.image);
  const pastedText = typeof body.text === "string" ? body.text.trim().slice(0, 6000) : "";

  if (!facts && !image && pastedText.length < 10) {
    return fail(400, "nothing_to_read", "Please add a clear photo of the paper, or paste the message text.");
  }

  try {
    const result = await runPipeline(
      facts ? { facts } : image ? { image } : { pastedText },
      language,
    );
    if (!result.facts.isDocument || (!result.facts.transcript && result.facts.legibility === "poor")) {
      return fail(422, "not_readable", "We could not read a paper in this photo. Please take a clear, close photo in good light.");
    }
    // Nothing is stored: the photo and the text live only for this request.
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof ModelError ? error.status : 500;
    if (status === 429) return fail(429, "ai_busy", "The AI service is busy right now. Please try again in a minute.");
    return fail(502, "ai_failed", "The AI service did not answer properly. Please try again.");
  }
}
