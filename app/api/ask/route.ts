import { hasModelKey, ModelError } from "@/lib/ai";
import { allowRequest, visitorKey } from "@/lib/guard";
import { findLanguage } from "@/lib/languages";
import { answerQuestion, cleanFacts } from "@/lib/pipeline";
import { findSignals } from "@/lib/risk";

export const maxDuration = 60;

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  if (!hasModelKey()) return fail(503, "no_key", "The AI key is not set on the server yet.");
  if (!allowRequest("ask:" + visitorKey(request), 30)) {
    return fail(429, "too_many", "Too many questions in a short time. Please try again after a few minutes.");
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_request", "The request could not be read.");
  }

  const question = typeof body.question === "string" ? body.question.trim().slice(0, 400) : "";
  const f = (body.facts ?? {}) as Record<string, unknown>;
  const facts = cleanFacts({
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
  if (question.length < 2 || !facts.transcript) {
    return fail(400, "bad_request", "Please type a question about the paper.");
  }

  try {
    // Signals are worked out again on the server, so the browser cannot hide them.
    const signals = findSignals(facts.transcript, facts.contactPoints);
    const answer = await answerQuestion(facts, signals, question, findLanguage(body.lang));
    return Response.json({ answer }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof ModelError ? error.status : 500;
    if (status === 429) return fail(429, "ai_busy", "The AI service is busy right now. Please try again in a minute.");
    return fail(502, "ai_failed", "The AI service did not answer properly. Please try again.");
  }
}
