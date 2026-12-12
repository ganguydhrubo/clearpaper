import type { ContactPoint, RiskLevel, Signal } from "./types";

/**
 * Rule engine for fraud warning signs.
 *
 * It does not use AI. It reads the exact words and links found on the paper
 * and checks them against patterns that Indian cyber-crime advisories warn
 * about. Because it is plain code, the same paper always gives the same
 * answer, and every warning shows the words that caused it.
 */

/** Hosts that really belong to the organisation named by the keyword. */
const OFFICIAL_HOSTS: Record<string, string[]> = {
  sbi: ["sbi.co.in", "onlinesbi.sbi", "sbi.bank.in", "sbicard.com"],
  hdfc: ["hdfcbank.com", "hdfc.bank.in", "hdfc.com"],
  icici: ["icicibank.com", "icici.bank.in"],
  axis: ["axisbank.com", "axis.bank.in"],
  kotak: ["kotak.com", "kotak.bank.in"],
  pnb: ["pnbindia.in", "pnb.bank.in"],
  paytm: ["paytm.com", "paytmbank.com"],
  phonepe: ["phonepe.com"],
  uidai: ["uidai.gov.in"],
  aadhaar: ["uidai.gov.in"],
  incometax: ["incometax.gov.in"],
  epfo: ["epfindia.gov.in"],
  irctc: ["irctc.co.in"],
  npci: ["npci.org.in"],
  rbi: ["rbi.org.in"],
  lic: ["licindia.in"],
  kyc: [],
  electricity: [],
  bijli: [],
  fastag: [],
  challan: ["parivahan.gov.in"],
};

const TRUSTED_SUFFIXES = [".gov.in", ".nic.in", ".bank.in", ".ac.in", ".edu.in"];

const SHORTENERS = [
  "bit.ly", "tinyurl.com", "t.co", "cutt.ly", "rb.gy", "is.gd", "shorturl.at",
  "goo.gl", "tiny.cc", "ow.ly", "rebrand.ly", "t.ly", "s.id",
];

const FREE_MAIL = [
  "gmail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "outlook.com",
  "hotmail.com", "rediffmail.com", "protonmail.com", "proton.me",
];

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|in|net|org|xyz|top|info|co|live|online|site|app|link|ly|me|cc|shop|club|vip)(?:\/[^\s<>"')]*)?/gi;
const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const UPI_PATTERN = /\b[a-z0-9._-]{2,}@(?:ybl|ibl|axl|okaxis|oksbi|okhdfcbank|okicici|paytm|ptyes|ptsbi|pthdfc|ptaxis|upi|apl|yapl|fbl|jupiteraxis|naviaxis|sbi|icici|hdfcbank|kotak|axisbank|pnb|barodampay|freecharge|ikwik|airtel|jio|slc|superyes|waaxis|wahdfcbank|wasbi|waicici)\b/gi;

export function hostOf(raw: string): string {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "");
  s = s.split(/[/?#]/)[0];
  return s.replace(/[.,;:]+$/, "");
}

function endsWithHost(host: string, official: string): boolean {
  return host === official || host.endsWith("." + official);
}

export function isTrustedHost(host: string): boolean {
  if (TRUSTED_SUFFIXES.some((s) => host.endsWith(s))) return true;
  return Object.values(OFFICIAL_HOSTS).some((list) =>
    list.some((official) => endsWithHost(host, official)),
  );
}

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + length + 40);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function firstMatch(text: string, pattern: RegExp): { hit: string; at: number } | null {
  const m = pattern.exec(text);
  return m ? { hit: m[0], at: m.index } : null;
}

export function findSignals(transcript: string, contactPoints: ContactPoint[] = []): Signal[] {
  const text = (transcript || "").replace(/ /g, " ");
  const lower = text.toLowerCase();
  const signals: Signal[] = [];
  const add = (id: string, title: string, evidence: string, weight: number) => {
    if (!signals.some((s) => s.id === id)) signals.push({ id, title, evidence, weight });
  };

  // Links: from the words on the paper and from the fields the reader found.
  const urls = new Set<string>();
  for (const m of lower.matchAll(URL_PATTERN)) urls.add(m[0]);
  for (const c of contactPoints) if (c.kind === "url") urls.add(c.value.toLowerCase());
  const emailHosts = new Set<string>();
  const emails = new Set<string>();
  for (const m of lower.matchAll(EMAIL_PATTERN)) emails.add(m[0]);
  for (const c of contactPoints) if (c.kind === "email") emails.add(c.value.toLowerCase());
  for (const e of emails) emailHosts.add(e.split("@")[1] ?? "");

  for (const url of urls) {
    const host = hostOf(url);
    if (!host || emailHosts.has(host) || [...emails].some((e) => e.endsWith(host))) continue;
    if (SHORTENERS.some((s) => endsWithHost(host, s))) {
      add("short_link", "Uses a shortened link that hides the real website", url, 3);
      continue;
    }
    if (isTrustedHost(host)) continue;
    const squashed = host.replace(/[^a-z0-9]/g, "");
    const brand = Object.keys(OFFICIAL_HOSTS).find((k) => squashed.includes(k));
    if (brand) {
      add(
        "lookalike_site",
        "Website name copies a bank or government name but is not the official site",
        url,
        4,
      );
    }
  }

  if (/\.apk\b/.test(lower) || /\b(anydesk|teamviewer|quicksupport|rustdesk|screen ?share app)\b/.test(lower)) {
    const hit = firstMatch(lower, /\.apk\b|anydesk|teamviewer|quicksupport|rustdesk|screen ?share app/);
    add("remote_app", "Asks you to install an app file or a screen-sharing app", snippet(text, hit?.at ?? 0, 12), 5);
  }

  const secret = firstMatch(
    lower,
    /\b(?:share|send|tell|provide|enter|submit|give|confirm|verify)\b[^.\n]{0,60}\b(?:otp|cvv|upi pin|atm pin|mpin|pin|password|card number)\b|\b(?:otp|cvv|upi pin|atm pin|mpin|password)\b[^.\n]{0,40}\b(?:share|send|tell|provide|enter|submit|give)\b/,
  );
  if (secret && !/\b(?:do not|don't|never|not to)\b[^.\n]{0,30}$/.test(lower.slice(Math.max(0, secret.at - 40), secret.at + 8))) {
    add("asks_secret", "Asks for OTP, PIN, password or card details", snippet(text, secret.at, secret.hit.length), 5);
  }

  const threat = /\b(?:block(?:ed)?|suspend(?:ed)?|deactivat(?:ed|ion)|disconnect(?:ed|ion)?|frozen|freeze|arrest(?:ed)?|legal action|fir\b|terminated)\b/.exec(lower);
  const hurry = /\b(?:within|in|next)\s+\d{1,2}\s*(?:hours?|hrs?|minutes?|mins?)\b|\btonight\b|\btoday\b|\bimmediately\b|\burgent(?:ly)?\b|\b(?:9|09)[:.]30\s*pm\b/.exec(lower);
  if (threat && hurry) {
    add(
      "threat_hurry",
      "Threatens a block, cut or arrest and gives very little time",
      `${snippet(text, threat.index, threat[0].length)} … ${hurry[0]}`,
      3,
    );
  }

  const prize = firstMatch(lower, /\b(?:lottery|lucky draw|you have won|you won|prize money|jackpot|kbc|cash reward of)\b/);
  if (prize) add("prize", "Says you have won a prize or lottery", snippet(text, prize.at, prize.hit.length), 4);

  const fee = firstMatch(lower, /\b(?:processing|registration|security|verification|clearance|file) (?:fee|fees|charge|charges|deposit)\b/);
  if (fee && /\b(?:loan|job|offer|prize|refund|reward|lottery|work from home|part[- ]time)\b/.test(lower)) {
    add("advance_fee", "Asks for a fee first to release a loan, job, refund or prize", snippet(text, fee.at, fee.hit.length), 3);
  }

  const claimsOrg = /\b(?:bank|limited|ltd|department|ministry|government|govt|board|corporation|authority|customer care|officer|electricity|police)\b/.test(lower);
  const freeMail = [...emails].find((e) => FREE_MAIL.some((d) => e.endsWith("@" + d)));
  if (freeMail && claimsOrg) {
    add("free_email", "An office or bank is using a free personal email address", freeMail, 3);
  }

  const upis = new Set<string>();
  for (const m of lower.matchAll(UPI_PATTERN)) upis.add(m[0]);
  for (const c of contactPoints) if (c.kind === "upi") upis.add(c.value.toLowerCase());
  const payVerb = /\b(?:pay|send|transfer|deposit|remit|recharge)\b/.test(lower);
  const personalUpi = [...upis].find((u) => /^\d{10}@/.test(u) || /@(?:ybl|ibl|axl|ok[a-z]+|paytm|pt[a-z]+|wa[a-z]+|apl|yapl)$/.test(u));
  if (personalUpi && payVerb) {
    add("personal_upi", "Asks you to pay to a personal UPI ID, not to a company account", personalUpi, 3);
  }

  const kyc = /\bkyc\b/.exec(lower);
  if (kyc && /\b(?:update|expire[ds]?|pending|incomplete|re-?verify)\b/.test(lower) && (urls.size > 0 || /\b(?:call|whatsapp|contact)\b[^.\n]{0,25}\d{10}/.test(lower))) {
    add("kyc_push", "Asks you to update KYC through a link or a phone number", snippet(text, kyc.index, 3), 2);
  }

  const mobileCare = /\b(?:customer care|helpline|officer|executive|whatsapp)\b[^.\n]{0,40}(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.exec(lower);
  if (mobileCare && claimsOrg) {
    add("mobile_helpline", "The helpline is an ordinary mobile number", snippet(text, mobileCare.index, mobileCare[0].length), 2);
  }

  return signals.sort((a, b) => b.weight - a.weight);
}

export function scoreOf(signals: Signal[]): number {
  return signals.reduce((sum, s) => sum + s.weight, 0);
}

export function levelFromSignals(signals: Signal[]): RiskLevel {
  const score = scoreOf(signals);
  if (score >= 5) return "danger";
  if (score >= 2) return "careful";
  return "safe";
}

const ORDER: RiskLevel[] = ["safe", "careful", "danger"];

/** The final level is never lower than what the rules found. */
export function higherRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}
