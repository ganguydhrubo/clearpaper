import { describe, expect, it } from "vitest";
import { findSignals, higherRisk, hostOf, isTrustedHost, levelFromSignals } from "./risk";

const ids = (text: string) => findSignals(text).map((s) => s.id);

describe("hostOf", () => {
  it("strips scheme, www, path and trailing dots", () => {
    expect(hostOf("https://www.Example.com/path?x=1")).toBe("example.com");
    expect(hostOf("bit.ly/abc.")).toBe("bit.ly");
  });
});

describe("isTrustedHost", () => {
  it("trusts government and official bank hosts", () => {
    expect(isTrustedHost("incometax.gov.in")).toBe(true);
    expect(isTrustedHost("eportal.incometax.gov.in")).toBe(true);
    expect(isTrustedHost("retail.onlinesbi.sbi")).toBe(true);
  });
  it("does not trust a host that only contains an official name", () => {
    expect(isTrustedHost("sbi.co.in.kyc-update.xyz")).toBe(false);
    expect(isTrustedHost("incometax-gov-in.com")).toBe(false);
  });
});

describe("findSignals", () => {
  it("flags a fake bank KYC message as danger", () => {
    const text =
      "Dear customer, your SBI account will be blocked within 24 hours. " +
      "Update your KYC now at http://sbi-kyc-update.xyz/login or call customer care 9876543210.";
    const found = findSignals(text);
    expect(found.map((s) => s.id)).toEqual(
      expect.arrayContaining(["lookalike_site", "threat_hurry", "kyc_push", "mobile_helpline"]),
    );
    expect(levelFromSignals(found)).toBe("danger");
  });

  it("flags the electricity disconnection scam", () => {
    const text =
      "Dear consumer, your electricity power will be disconnected tonight at 9.30 pm " +
      "because your previous month bill was not updated. Please immediately contact our electricity officer 8240471159.";
    expect(ids(text)).toEqual(expect.arrayContaining(["threat_hurry", "mobile_helpline"]));
    expect(levelFromSignals(findSignals(text))).toBe("danger");
  });

  it("flags requests for OTP or PIN", () => {
    expect(ids("To receive the refund, please share the OTP sent to your mobile.")).toContain("asks_secret");
  });

  it("does not flag advice that says never share the OTP", () => {
    expect(ids("The bank will never ask you to share your OTP or PIN with anyone.")).not.toContain("asks_secret");
  });

  it("flags shortened links, app files and screen-sharing apps", () => {
    expect(ids("Pay your pending challan here: https://bit.ly/3xYzAbc")).toContain("short_link");
    expect(ids("Download PM-Kisan.apk to get your payment")).toContain("remote_app");
    expect(ids("Our officer will help you. Please install AnyDesk first.")).toContain("remote_app");
  });

  it("flags prize and advance-fee messages", () => {
    const text = "Congratulations! You have won Rs 25,00,000 in KBC lucky draw. Pay processing fee of Rs 8,500 to claim the prize.";
    expect(ids(text)).toEqual(expect.arrayContaining(["prize", "advance_fee"]));
  });

  it("flags an office that writes from a free email address", () => {
    expect(ids("Income Tax Department. Reply to refund.itdept@gmail.com with your bank details.")).toContain("free_email");
  });

  it("flags payment to a personal UPI ID", () => {
    expect(ids("Pay Rs 1,499 registration to 9812345678@ybl to confirm your job offer.")).toContain("personal_upi");
  });

  it("uses contact points found by the reader", () => {
    const found = findSignals("Please complete verification.", [{ kind: "url", value: "hdfc-netbanking-secure.top/verify" }]);
    expect(found.map((s) => s.id)).toContain("lookalike_site");
  });

  it("stays calm on a real income tax intimation", () => {
    const text =
      "Income Tax Department, Government of India. Intimation under section 143(1). " +
      "Assessment Year 2026-27. Net amount payable: Rs 4,320. Please pay within 30 days of receipt of this intimation " +
      "through the e-filing portal https://www.incometax.gov.in. For queries call 1800 103 0025.";
    const found = findSignals(text);
    expect(found).toEqual([]);
    expect(levelFromSignals(found)).toBe("safe");
  });

  it("stays calm on a normal electricity bill", () => {
    const text =
      "CESC Limited. Consumer No 12345678901. Bill month November 2026. Units consumed 212. " +
      "Amount payable Rs 1,846. Due date 24-12-2026. Pay online at www.cesc.co.in or at any CESC cash office. " +
      "Supply may be disconnected if the bill is not paid within 15 days after the due date.";
    expect(levelFromSignals(findSignals(text))).toBe("safe");
  });

  it("gives the same answer every time and shows evidence", () => {
    const text = "Your account is suspended. Verify immediately at http://icici-secure-login.online";
    const a = findSignals(text);
    const b = findSignals(text);
    expect(a).toEqual(b);
    for (const s of a) expect(s.evidence.length).toBeGreaterThan(0);
  });
});

describe("higherRisk", () => {
  it("never lets the AI lower what the rules found", () => {
    expect(higherRisk("danger", "safe")).toBe("danger");
    expect(higherRisk("safe", "careful")).toBe("careful");
    expect(higherRisk("safe", "safe")).toBe("safe");
  });
});
