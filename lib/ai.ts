/**
 * Thin model client. Works with Google Gemini or Groq, whichever key is set.
 * Keys stay on the server; the browser never sees them.
 */

export interface ModelImage {
  mimeType: string;
  base64: string;
}

export interface ModelCall {
  system: string;
  user: string;
  image?: ModelImage;
  json?: boolean;
}

export class ModelError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

/** The provider's own error text (rate limit, bad model name). It never contains the paper. */
async function providerError(name: string, res: Response): Promise<ModelError> {
  const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
  return new ModelError(`${name} replied ${res.status}: ${body}`, res.status);
}

export function hasModelKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
}

interface Attempt {
  provider: "gemini" | "groq";
  model: string;
  timeoutMs: number;
}

async function callGemini(call: ModelCall, model: string, timeoutMs: number): Promise<string> {
  const parts: unknown[] = [];
  if (call.image) parts.push({ inline_data: { mime_type: call.image.mimeType, data: call.image.base64 } });
  parts.push({ text: call.user });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: call.system }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 4096,
          ...(call.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!res.ok) throw await providerError("Gemini", res);
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts ?? [])
    .filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? "")
    .join("");
  if (!text) throw new ModelError("Gemini gave an empty answer", 502);
  return text;
}

async function callGroq(call: ModelCall, model: string, timeoutMs: number): Promise<string> {
  const content: unknown[] = [{ type: "text", text: call.user }];
  if (call.image) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${call.image.mimeType};base64,${call.image.base64}` },
    });
  }
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_completion_tokens: 4096,
      ...(call.json ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: call.system },
        { role: "user", content: call.image ? content : call.user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw await providerError("Groq", res);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text) throw new ModelError("Groq gave an empty answer", 502);
  return stripThinking(text);
}

/**
 * Free AI tiers are small and sometimes busy, so every call has a chain of
 * attempts across two providers. The whole chain fits inside one request.
 *  - Photos: Gemini reads Indian scripts well and has the larger free quota.
 *  - Text:   Groq answers in about a second; Gemini is the backup.
 */
export function planAttempts(hasImage: boolean, env: Record<string, string | undefined> = process.env): Attempt[] {
  const geminiFast = env.GEMINI_MODEL || "gemini-flash-lite-latest";
  const groqVision = env.GROQ_MODEL || "qwen/qwen3.8-27b";
  const groqText = env.GROQ_TEXT_MODEL || "openai/gpt-oss-120b";
  const plan: Attempt[] = hasImage
    ? [
        { provider: "gemini", model: geminiFast, timeoutMs: 16_000 },
        { provider: "groq", model: groqVision, timeoutMs: 12_000 },
      ]
    : [
        { provider: "groq", model: groqText, timeoutMs: 9_000 },
        { provider: "gemini", model: geminiFast, timeoutMs: 10_000 },
        { provider: "groq", model: groqVision, timeoutMs: 9_000 },
      ];
  return plan.filter((a) => (a.provider === "gemini" ? env.GEMINI_API_KEY : env.GROQ_API_KEY));
}

/** Tries each attempt in order and returns the first good answer. */
export async function callModel(call: ModelCall): Promise<string> {
  const attempts = planAttempts(Boolean(call.image));
  if (attempts.length === 0) throw new ModelError("No AI key is set on the server", 503);
  let lastError: unknown;
  for (const attempt of attempts) {
    const started = Date.now();
    try {
      return attempt.provider === "gemini"
        ? await callGemini(call, attempt.model, attempt.timeoutMs)
        : await callGroq(call, attempt.model, attempt.timeoutMs);
    } catch (error) {
      lastError = error;
      // Log only the provider, the reason and the time. Never the paper's content.
      console.error(
        `[ai] ${attempt.provider}/${attempt.model} failed after ${Date.now() - started} ms: ${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
    }
  }
  throw lastError instanceof Error ? lastError : new ModelError("The AI service failed", 502);
}

/** Some models print their private reasoning first; the reader must never see it. */
export function stripThinking(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "").trim();
}

/** Models sometimes wrap JSON in a code fence or add a line before it. */
export function parseJsonObject(raw: string): Record<string, unknown> {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new ModelError("The AI answer was not readable", 502);
  try {
    const value = JSON.parse(raw.slice(start, end + 1));
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new ModelError("The AI answer was not readable", 502);
}
