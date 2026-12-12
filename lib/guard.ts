/**
 * Simple per-visitor limit so a public demo cannot burn the free AI quota.
 * It lives in memory, so each server instance counts on its own. That is
 * enough for a hackathon demo; a shared store would be the next step.
 */

const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

export function allowRequest(key: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  }
  return true;
}

export function visitorKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  return forwarded.split(",")[0].trim() || "unknown";
}

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Splits a data URL into type and base64, or returns null when it is not a small allowed image. */
export function parseImageDataUrl(value: unknown): { mimeType: string; base64: string } | null {
  if (typeof value !== "string") return null;
  const match = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match || !IMAGE_TYPES.includes(match[1])) return null;
  if (match[2].length * 0.75 > MAX_IMAGE_BYTES) return null;
  return { mimeType: match[1], base64: match[2] };
}
