/** Shared types for the read -> check -> explain pipeline. */

export type RiskLevel = "safe" | "careful" | "danger";

export type ContactKind = "url" | "phone" | "email" | "upi";

export interface ContactPoint {
  kind: ContactKind;
  value: string;
}

export interface DocDate {
  label: string;
  /** YYYY-MM-DD, or empty when the paper does not give a full date. */
  iso: string;
}

/** Stage 1 output: what is written on the paper, with no opinion added. */
export interface Facts {
  isDocument: boolean;
  docType: string;
  sender: string;
  docLanguage: string;
  transcript: string;
  amounts: string[];
  dates: DocDate[];
  referenceNumbers: string[];
  contactPoints: ContactPoint[];
  requestedActions: string[];
  legibility: "good" | "partial" | "poor";
}

/** Stage 2 output: one warning sign found by the rule engine. */
export interface Signal {
  id: string;
  title: string;
  evidence: string;
  weight: number;
}

export interface ActionStep {
  text: string;
  by: string;
}

/** Stage 3 output: the explanation, written in the reader's language. */
export interface Explanation {
  summary: string;
  keyPoints: string[];
  actions: ActionStep[];
  deadlineIso: string;
  deadlineLabel: string;
  amount: string;
  ifIgnored: string;
  riskLevel: RiskLevel;
  riskReasons: string[];
  safeNextStep: string;
}

export interface ExplainResult {
  facts: Facts;
  signals: Signal[];
  explanation: Explanation;
  /** Final level: the higher of the rule engine and the AI opinion. */
  risk: RiskLevel;
  lang: string;
  tookMs: number;
}
