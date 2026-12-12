"use client";

import { useEffect, useRef, useState } from "react";
import { LANGUAGES, findLanguage } from "@/lib/languages";
import { buildReminderIcs, buildShareText } from "@/lib/reminder";
import type { ExplainResult, RiskLevel } from "@/lib/types";

const SAMPLES = [
  { id: "bill", file: "/samples/bill.jpg", title: "Electricity bill", note: "Genuine style" },
  { id: "tax", file: "/samples/tax.jpg", title: "Income tax notice", note: "Genuine style" },
  { id: "kyc", file: "/samples/kyc.jpg", title: "Bank KYC message", note: "Fraud style" },
  { id: "job", file: "/samples/job.jpg", title: "Job offer letter", note: "Fraud style" },
];

const STEPS = ["Reading the paper", "Checking for fraud signs", "Writing it in simple words"];

const RISK_TEXT: Record<RiskLevel, { label: string; icon: string }> = {
  safe: { label: "Looks normal", icon: "✓" },
  careful: { label: "Check before you act", icon: "!" },
  danger: { label: "Likely fraud. Do not pay or click", icon: "✕" },
};

const QUICK_QUESTIONS = ["How much do I have to pay?", "What is the last date?", "Whom should I contact?"];

/** Shrinks a photo in the browser so uploads stay small on slow mobile data. */
async function toJpegDataUrl(source: Blob | string, maxSide = 1600): Promise<string> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("This file is not a photo we can open."));
      img.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare the photo.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("No internet connection. Please check and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || "Something went wrong. Please try again.");
  return data as T;
}

export default function Home() {
  const [lang, setLang] = useState("en");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [result, setResult] = useState<ExplainResult | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<{ q: string; a: string }[]>([]);
  const [sampleId, setSampleId] = useState("");
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  // The three labels follow the real order of work on the server.
  useEffect(() => {
    if (!busy) return;
    const timers = [setTimeout(() => setStep(1), 3500), setTimeout(() => setStep(2), 6500)];
    return () => timers.forEach(clearTimeout);
  }, [busy]);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  function stopVoice() {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }

  async function run(body: Record<string, unknown>, langCode: string) {
    stopVoice();
    setBusy(true);
    const sameReading = Boolean(body.facts) || (Boolean(body.sample) && result !== null);
    setStep(sameReading ? 2 : 0);
    setError("");
    setVoiceNote("");
    try {
      const data = await postJson<ExplainResult>("/api/explain", { ...body, lang: langCode });
      setResult(data);
      if (!sameReading) setChat([]);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSample(id: string, file: string) {
    setResult(null);
    setSampleId(id);
    setPreview(file);
    void run({ sample: id }, lang);
  }

  async function handleImage(source: Blob | string) {
    setResult(null);
    setSampleId("");
    setError("");
    try {
      const dataUrl = await toJpegDataUrl(source);
      setPreview(dataUrl);
      await run({ image: dataUrl }, lang);
    } catch (e) {
      setError(e instanceof Error ? e.message : "This photo could not be opened.");
    }
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose a photo (JPG or PNG). PDF files are not supported yet.");
      return;
    }
    void handleImage(file);
  }

  function submitPasted() {
    const textValue = pasted.trim();
    if (textValue.length < 10) {
      setError("Please paste the full message. It is too short to read.");
      return;
    }
    setResult(null);
    setSampleId("");
    setPreview("");
    setPasteOpen(false);
    void run({ text: textValue }, lang);
  }

  function changeLanguage(code: string) {
    setLang(code);
    if (result && !busy && code !== result.lang) void run(sampleId ? { sample: sampleId } : { facts: result.facts }, code);
  }

  function speak() {
    if (!result) return;
    const synth = window.speechSynthesis;
    if (!synth) {
      setVoiceNote("This browser cannot read aloud.");
      return;
    }
    if (speaking) return stopVoice();
    const e = result.explanation;
    const language = findLanguage(result.lang);
    const parts = [RISK_TEXT[result.risk].label && e.riskReasons[0], e.summary, ...e.actions.map((a) => a.text), e.ifIgnored];
    const utterance = new SpeechSynthesisUtterance(parts.filter(Boolean).join(". "));
    utterance.lang = language.speech;
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(language.code));
    if (voice) utterance.voice = voice;
    else if (synth.getVoices().length > 0 && language.code !== "en") {
      setVoiceNote(`This device has no ${language.name} voice installed. It may read in another voice or stay silent.`);
    }
    utterance.rate = 0.92;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  }

  function downloadReminder() {
    if (!result?.explanation.deadlineIso) return;
    const e = result.explanation;
    const title = `${e.deadlineLabel || "Last date"}: ${result.facts.docType}`;
    const details = [e.summary, e.amount && `Amount: ${e.amount}`, ...e.actions.map((a, i) => `${i + 1}. ${a.text}`)]
      .filter(Boolean)
      .join("\n");
    const blob = new Blob([buildReminderIcs(e.deadlineIso, title, details)], { type: "text/calendar" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clearpaper-reminder.ics";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function ask(q: string) {
    const clean = q.trim();
    if (!result || clean.length < 2 || asking) return;
    setAsking(true);
    setQuestion("");
    try {
      const data = await postJson<{ answer: string }>("/api/ask", { facts: result.facts, question: clean, lang: result.lang });
      setChat((c) => [...c, { q: clean, a: data.answer }]);
    } catch (e) {
      setChat((c) => [...c, { q: clean, a: e instanceof Error ? e.message : "Could not answer. Please try again." }]);
    } finally {
      setAsking(false);
    }
  }

  function reset() {
    stopVoice();
    setResult(null);
    setSampleId("");
    setPreview("");
    setError("");
    setChat([]);
    setPasted("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const e = result?.explanation;
  const rtl = result?.lang === "ur";

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="30" height="30">
              <path d="M7 3h13l6 6v20H7z" fill="#fff" stroke="#0f5d57" strokeWidth="2" strokeLinejoin="round" />
              <path d="M20 3v6h6" fill="none" stroke="#0f5d57" strokeWidth="2" strokeLinejoin="round" />
              <path d="M11.5 19.5l3.5 3.5 6-7" fill="none" stroke="#e8891c" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="brandName">ClearPaper</span>
        </div>
        <p className="tag">Photo of any official paper → simple words in your language → what to do → fraud check.</p>
      </header>

      <section className="card" aria-labelledby="langTitle">
        <h2 id="langTitle" className="stepTitle"><span className="num">1</span> Choose your language</h2>
        <div className="chips" role="radiogroup" aria-label="Language">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              role="radio"
              aria-checked={lang === l.code}
              className={lang === l.code ? "chip on" : "chip"}
              disabled={busy}
              onClick={() => changeLanguage(l.code)}
            >
              {l.native}
            </button>
          ))}
        </div>
      </section>

      {!result && (
        <section className="card" aria-labelledby="addTitle">
          <h2 id="addTitle" className="stepTitle"><span className="num">2</span> Show us the paper</h2>
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPick} />
          <div className="actions">
            <button type="button" className="btn primary" disabled={busy} onClick={() => cameraInput.current?.click()}>
              Take a photo
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>
              Choose from gallery
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setPasteOpen((v) => !v)}>
              Paste an SMS or WhatsApp message
            </button>
          </div>

          {pasteOpen && (
            <div className="paste">
              <label htmlFor="pasteBox">Paste the message here</label>
              <textarea
                id="pasteBox"
                rows={5}
                maxLength={6000}
                value={pasted}
                onChange={(ev) => setPasted(ev.target.value)}
                placeholder="Example: Dear customer, your account will be blocked today. Update KYC at ..."
              />
              <button type="button" className="btn primary" disabled={busy} onClick={submitPasted}>
                Explain this message
              </button>
            </div>
          )}

          <p className="hint">No paper with you? Try one of these sample papers. They are made up for this demo; the people and companies are not real.</p>
          <div className="samples">
            {SAMPLES.map((s) => (
              <button key={s.id} type="button" className="sample" disabled={busy} onClick={() => handleSample(s.id, s.file)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.file} alt="" loading="lazy" />
                <span className="sampleTitle">{s.title}</span>
                <span className="sampleNote">{s.note}</span>
              </button>
            ))}
          </div>
          <p className="privacy">Your photo is read once and then thrown away. Nothing is saved. No login.</p>
        </section>
      )}

      {busy && (
        <section className="card progress" role="status" aria-live="polite">
          {preview && !result && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="thumb" src={preview} alt="The paper you added" />
          )}
          <ol>
            {STEPS.map((label, i) => (
              <li key={label} className={i < step ? "done" : i === step ? "now" : ""}>
                <span className="dot" aria-hidden="true" />
                {label}
                {i === 2 ? ` (${findLanguage(lang).name})` : ""}
              </li>
            ))}
          </ol>
        </section>
      )}

      {error && (
        <section className="card errorBox" role="alert">
          <strong>Could not finish.</strong> {error}
        </section>
      )}

      {result && e && (
        <section ref={resultRef} className="result" aria-label="Explanation of your paper">
          <div className={`risk ${result.risk}`}>
            <span className="riskIcon" aria-hidden="true">{RISK_TEXT[result.risk].icon}</span>
            <div dir={rtl ? "rtl" : undefined}>
              <p className="riskLabel">{RISK_TEXT[result.risk].label}</p>
              <ul>
                {e.riskReasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          </div>

          <div className="card" dir={rtl ? "rtl" : undefined}>
            <div className="cardHead">
              <h2>{result.facts.docType || "Your paper"}</h2>
              <button type="button" className="btn small" onClick={speak} aria-pressed={speaking}>
                {speaking ? "Stop" : "Listen"}
              </button>
            </div>
            {result.facts.sender && <p className="from">From: {result.facts.sender}</p>}
            <p className="summary">{e.summary}</p>
            {voiceNote && <p className="note">{voiceNote}</p>}
            {result.facts.legibility !== "good" && (
              <p className="note">Some parts of the photo were not clear. Please match the numbers below with the paper.</p>
            )}

            {(e.amount || e.deadlineIso) && (
              <div className="tiles">
                {e.amount && (
                  <div className="tile">
                    <span className="tileLabel">Amount</span>
                    <span className="tileValue">{e.amount}</span>
                  </div>
                )}
                {e.deadlineIso && (
                  <div className="tile">
                    <span className="tileLabel">{e.deadlineLabel || "Last date"}</span>
                    <span className="tileValue">
                      {new Date(e.deadlineIso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                    <button type="button" className="btn small" onClick={downloadReminder}>Add reminder to calendar</button>
                  </div>
                )}
              </div>
            )}

            {e.keyPoints.length > 0 && (
              <>
                <h3>Important points</h3>
                <ul className="points">{e.keyPoints.map((p) => <li key={p}>{p}</li>)}</ul>
              </>
            )}

            {e.actions.length > 0 && (
              <>
                <h3>What you should do</h3>
                <ol className="todo">
                  {e.actions.map((a) => (
                    <li key={a.text}>
                      {a.text}
                      {a.by && <span className="by">{a.by}</span>}
                    </li>
                  ))}
                </ol>
              </>
            )}

            {e.ifIgnored && (
              <>
                <h3>If you do nothing</h3>
                <p>{e.ifIgnored}</p>
              </>
            )}
            {e.safeNextStep && <p className="next">{e.safeNextStep}</p>}
          </div>

          {result.signals.length > 0 && (
            <div className="card">
              <h2>What the fraud checker found</h2>
              <p className="note">These checks are fixed rules, not AI guesses. Each one shows the exact words from the paper.</p>
              <ul className="signals">
                {result.signals.map((s) => (
                  <li key={s.id}>
                    <strong>{s.title}</strong>
                    <q>{s.evidence}</q>
                  </li>
                ))}
              </ul>
              <p className="note">Fraud helpline: call 1930 or report at cybercrime.gov.in</p>
            </div>
          )}

          <div className="card">
            <h2>Ask about this paper</h2>
            <div className="quick">
              {QUICK_QUESTIONS.map((q) => (
                <button key={q} type="button" className="chip" disabled={asking} onClick={() => void ask(q)}>{q}</button>
              ))}
            </div>
            {chat.map((c, i) => (
              <div key={i} className="qa" dir={rtl ? "rtl" : undefined}>
                <p className="q">{c.q}</p>
                <p className="a">{c.a}</p>
              </div>
            ))}
            {asking && <p className="note" role="status">Finding the answer…</p>}
            <form
              className="askRow"
              onSubmit={(ev) => {
                ev.preventDefault();
                void ask(question);
              }}
            >
              <label htmlFor="askBox" className="srOnly">Your question</label>
              <input
                id="askBox"
                value={question}
                maxLength={400}
                onChange={(ev) => setQuestion(ev.target.value)}
                placeholder="Type your question in any language"
              />
              <button type="submit" className="btn primary" disabled={asking || question.trim().length < 2}>Ask</button>
            </form>
          </div>

          <div className="actions row">
            <a
              className="btn"
              href={`https://wa.me/?text=${encodeURIComponent(buildShareText(result))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on WhatsApp
            </a>
            <button type="button" className="btn primary" onClick={reset}>Read another paper</button>
          </div>

          <details className="card raw">
            <summary>See the text we read from the paper</summary>
            <pre>{result.facts.transcript}</pre>
          </details>
        </section>
      )}

      <footer className="foot">
        <p>
          ClearPaper explains a paper. It cannot confirm from a photo that a paper is genuine. For money, tax or legal
          decisions, confirm with the office that sent it.
        </p>
        <p>Built in 48 hours for Rack It Up 2026 · Theme: AI for Everyday India</p>
      </footer>
    </main>
  );
}
