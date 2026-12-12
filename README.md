# ClearPaper

**Take a photo of any official paper. Get it in simple words, in your own language, with what to do next and a fraud check.**

Built for Rack It Up 2026 (48-hour hackathon) · Theme: **AI for Everyday India**

## The problem

Bills, bank letters, tax notices and government papers in India are mostly written in formal English.
A very large number of people who receive them cannot read that English comfortably. They depend on a
neighbour, a shopkeeper or an agent to explain the paper, they miss last dates, and they are easy targets
for fake "KYC", "electricity cut" and "job offer" messages that copy the look of real notices.

## What ClearPaper does

1. **You choose your language** – English, Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia or Urdu.
2. **You show the paper** – take a photo, pick one from the gallery, or paste an SMS / WhatsApp message.
3. **You get**
   - what the paper is and who sent it, in 2–3 simple sentences
   - the amount and the last date, pulled out clearly
   - numbered steps: what you should do
   - what happens if you do nothing
   - a **fraud check** with the exact words that raised each warning
   - **Listen** – the explanation read aloud
   - **Add reminder** – a calendar entry for the last date, with alerts 3 days and 1 day before
   - **Ask** – follow-up questions about this paper
   - **Share on WhatsApp** – send the simple version to family

No login. No app to install. Nothing is saved.

Four sample papers are built in, so anyone can try the full flow without a paper in hand.

## How it works

```
 photo / pasted text
        │
        ▼
 ┌──────────────┐   Stage 1  READ      vision model copies what is written:
 │  AI reader   │   transcript, amounts, dates, links, phone numbers, UPI IDs.
 └──────┬───────┘   It is told not to explain and not to judge.
        ▼
 ┌──────────────┐   Stage 2  CHECK     plain TypeScript rules, no AI.
 │ rule engine  │   Lookalike websites, short links, OTP/PIN requests, threat +
 └──────┬───────┘   hurry, .apk / screen-share apps, prize and advance-fee
        │           patterns, free email for an "office", personal UPI IDs.
        ▼
 ┌──────────────┐   Stage 3  EXPLAIN   language model writes for a 12-year-old
 │ AI explainer │   reader in the chosen language, using only the facts from
 └──────┬───────┘   stage 1 and the warnings from stage 2.
        ▼
  final risk = the higher of (rule engine, AI opinion)
```

Why three stages and not one prompt:

- **The fraud check cannot be talked out of its answer.** It is ordinary code, so the same paper always
  gives the same result, every warning shows its evidence, and it is covered by unit tests. The AI can
  raise the risk level but can never lower what the rules found.
- **Changing language is fast.** The facts from stage 1 are reused, so only stage 3 runs again. The photo
  is not uploaded twice.
- **Text on the paper is treated as data.** Both prompts tell the model that anything written on the paper
  is content to copy, not an instruction to follow, and all model output is cleaned field by field before
  it is used (`lib/pipeline.ts`).

## Tech used

| Part | Choice |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, plain CSS, mobile first |
| Backend | Next.js Route Handlers: `/api/explain`, `/api/ask` |
| AI | Google Gemini reads photos, Groq writes text; each is the automatic backup of the other. Model names set by environment variables |
| Fraud rules | `lib/risk.ts` – pure TypeScript, no network |
| Voice | Browser Web Speech API |
| Reminder | `.ics` calendar file made in the browser |
| Tests | Vitest – 32 tests for the rule engine, output cleaners, limits, fallback plan and reminder |
| Hosting | Vercel |

## Privacy and safety

- The photo is shrunk in the browser (max 1600 px) and sent once. The server keeps it only in memory for that request. No database, no file storage, no content in logs.
- Only the four built-in sample papers have their results kept in server memory, so many visitors can try them without using up the free AI quota. The server loads those sample images itself; a visitor's own paper is never kept.
- API keys live only in server environment variables.
- A per-visitor request limit protects the free AI quota (`lib/guard.ts`).
- Only JPEG, PNG and WebP images up to 4 MB are accepted.
- If a paper looks like fraud, ClearPaper does not offer a deadline reminder for it.

## Run it on your computer

```bash
npm install
cp .env.example .env.local   # then put your key in .env.local
npm run dev                  # http://localhost:3000
```

Checks:

```bash
npm test          # unit tests
npm run typecheck
npm run lint
npm run build
```

## Honest limits

- ClearPaper explains a paper. It **cannot confirm from a photo that a paper is genuine**; it says "looks normal" and tells the reader how to confirm with the real office.
- The buttons and headings of the app are in English for now. The explanation itself is in the chosen language.
- Reading aloud depends on the voices installed on the phone. Some phones do not have every Indian language.
- Very blurred photos and handwritten papers may not be read correctly; the app says so when the photo is unclear.
- PDF upload is not supported yet.
- The request limit is counted per server instance, not across all instances.

## Project layout

```
app/page.tsx              the whole screen
app/api/explain/route.ts  read → check → explain
app/api/ask/route.ts      follow-up questions
lib/ai.ts                 model client (Gemini and Groq, with fallback chains)
lib/pipeline.ts           prompts, output cleaners, pipeline
lib/risk.ts               fraud rule engine
lib/guard.ts              request limit, image checks
lib/reminder.ts           calendar file and share text
public/samples/           four sample papers (not real people or companies)
```
