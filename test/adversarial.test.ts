import { describe, expect, it } from "vitest";

import {
  decodeBase64,
  isConservativeBase64Text,
  recognizeBase64Text,
} from "../src/entries/base64.js";
import {
  parseAmbientTemporalCandidate,
  parseTemporalCandidate,
  presentTemporal,
} from "../src/entries/temporal.js";
import { parseUserAgent, USER_AGENT_PARSER_LIMITS } from "../src/entries/user-agent.js";

describe("adversarial temporal inputs", () => {
  const ref = 1_750_000_000_000_000_000n;

  it("refuses DST spring-forward gap and fall-back fold civil log timestamps", () => {
    // America/New_York skips 2024-03-10 02:30:00 and repeats 2024-11-03 01:30:00.
    expect(
      parseTemporalCandidate({
        family: "log_timestamp",
        text: "2024-03-10 02:30:00",
        context: { sourceZone: "America/New_York", referenceEpochNanoseconds: ref },
      }),
    ).toMatchObject({ status: "refused", reason: "ambiguous_civil_time" });

    expect(
      parseTemporalCandidate({
        family: "log_timestamp",
        text: "2024-11-03 01:30:00",
        context: { sourceZone: "America/New_York", referenceEpochNanoseconds: ref },
      }),
    ).toMatchObject({ status: "refused", reason: "ambiguous_civil_time" });
  });

  it.each([
    ["2023-02-29T12:00:00Z", "invalid_calendar_date"],
    ["2024-13-01T00:00:00Z", "invalid_calendar_date"],
    ["2024-01-01T23:59:60Z", "leap_second_unsupported"],
    ["2024-01-01T12:00:00-00:00", "unknown_offset"],
    ["2024-01-01T12:00:00+24:00", "invalid_numeric_offset"],
    ["2024-01-01T12:00:00.1234567890Z", "precision_exceeds_nanoseconds"],
    ["2024-01-01T24:00:00Z", "invalid_clock_time"],
  ])("refuses corrupt RFC 3339 instant %s with %s", (text, reason) => {
    expect(parseTemporalCandidate({ family: "rfc3339_instant", text })).toMatchObject({
      status: "refused",
      reason,
    });
  });

  it("refuses out-of-range explicit FILETIME, WebKit, HFS+, and Gregorian origins", () => {
    for (const origin of ["filetime", "webkit", "hfs_plus", "gregorian"] as const) {
      // Negative or far-future values beyond year 0001..9999 must fail closed.
      const tooLow = parseAmbientTemporalCandidate({
        family: "explicit_unix_epoch",
        text: "-9999999999999999999",
        epochOrigin: origin,
      });
      expect(tooLow, `${origin} tooLow`).toMatchObject({
        status: "refused",
        reason: "outside_supported_range",
      });

      const tooHigh = parseAmbientTemporalCandidate({
        family: "explicit_unix_epoch",
        text: "9999999999999999999",
        epochOrigin: origin,
      });
      expect(tooHigh, `${origin} tooHigh`).toMatchObject({
        status: "refused",
        reason: "outside_supported_range",
      });
    }
  });

  it("refuses out-of-bounds inferred epochs outside 2000-2040", () => {
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "0",
        epochOrigin: "unix",
      }),
    ).toMatchObject({ status: "refused", reason: "outside_supported_range" });

    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "3000000000",
        epochOrigin: "unix",
      }),
    ).toMatchObject({ status: "refused", reason: "outside_supported_range" });
  });

  it("converts valid FILETIME, WebKit, and HFS+ timestamps accurately", () => {
    const filetime = parseAmbientTemporalCandidate({
      family: "explicit_unix_epoch",
      text: "116444736000000000",
      epochOrigin: "filetime",
    });
    expect(filetime.status).toBe("accepted");
    if (filetime.status === "accepted") {
      const presented = presentTemporal(filetime.value, {
        profile: { zone: "utc", format: "iso_8601" },
        referenceEpochNanoseconds: ref,
      });
      expect(presented).toMatchObject({
        status: "presented",
        absolute: { text: "1970-01-01T00:00:00.0000000Z" },
      });
    }

    const hfs = parseAmbientTemporalCandidate({
      family: "explicit_unix_epoch",
      text: "2082844800",
      epochOrigin: "hfs_plus",
    });
    expect(hfs.status).toBe("accepted");
    if (hfs.status === "accepted") {
      expect(hfs.value.kind === "instant" ? hfs.value.epochNanoseconds : null).toBe(0n);
    }
  });

  it("refuses noncanonical Unix epochs and excessive digit counts", () => {
    expect(parseTemporalCandidate({ family: "explicit_unix_epoch", text: "001700000000" })).toMatchObject({
      status: "refused",
      reason: "noncanonical_epoch",
    });
    expect(parseTemporalCandidate({ family: "explicit_unix_epoch", text: "-0" })).toMatchObject({
      status: "refused",
      reason: "noncanonical_epoch",
    });
    expect(
      parseTemporalCandidate({ family: "explicit_unix_epoch", text: "12345678901234567890" }),
    ).toMatchObject({
      status: "refused",
      reason: "ambiguous_epoch_unit",
    });
  });
});

describe("adversarial Base64 false-positive rejection", () => {
  it.each([
    "deadbeefdeadbeef",
    "0123456789abcdef0123456789abcdef",
    "550e8400-e29b-41d4-a716-446655440000",
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
    "Authentication",
    "Authorization",
    "Investigations",
    "Notifications",
    "aGVsbG9=", // nonzero unused padding bits
    "aGVsbG8===", // malformed padding
    "AAECAwQFBgc=", // binary/control output
    "////", // invalid UTF-8
  ])("rejects false-positive or malformed candidate %s", (candidate) => {
    expect(recognizeBase64Text(candidate), candidate).toBeNull();
    expect(isConservativeBase64Text(candidate), candidate).toBe(false);
  });

  it("rejects oversized Base64 inputs above ambient and explicit limits", () => {
    const overAmbient = Buffer.from("hello world ".repeat(1_500)).toString("base64");
    expect(overAmbient.length).toBeGreaterThan(16_384);
    expect(recognizeBase64Text(overAmbient)).toBeNull();

    const overExplicit = Buffer.from("a".repeat(70_000)).toString("base64");
    expect(decodeBase64(overExplicit)).toMatchObject({ ok: false });
  });
});

describe("adversarial offensive User-Agent parsing", () => {
  it.each([
    ["sqlmap/1.9.10#stable (https://example.com)", "sqlmap"],
    ["nuclei/3.4.0 (https://example.com)", "Nuclei"],
    ["curl/8.7.1", "curl"],
    ["Mozilla/5.0 (compatible; Nikto/2.5.0)", "Nikto"],
    ["Burp Suite/2026.10", "Burp Suite"],
  ])("flags offensive or automation tool %s as %s", (ua, family) => {
    expect(parseUserAgent(ua)).toMatchObject({
      outcome: "parsed",
      bot: { family },
    });
  });

  it("treats spoofed dual-scanner and spoofed dual-browser strings as ambiguous", () => {
    expect(parseUserAgent("sqlmap/1.9.10 nuclei/3.4.0")).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-bot-signals",
    });
    expect(
      parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0 Firefox/127.0"),
    ).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-browser-signals",
    });
  });

  it("rejects malformed control characters, empty strings, and oversized UAs", () => {
    expect(parseUserAgent("")).toMatchObject({ outcome: "unknown", reason: "empty" });
    expect(parseUserAgent("curl/8.7.1\r\nX-Injected: 1")).toMatchObject({
      outcome: "unknown",
      reason: "malformed",
    });
    expect(parseUserAgent(`sqlmap/1.9 ${"A".repeat(USER_AGENT_PARSER_LIMITS.inputBytes)}`)).toMatchObject({
      outcome: "unknown",
      reason: "oversized",
    });
  });
});
