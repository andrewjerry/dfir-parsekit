import { describe, expect, it } from "vitest";

import {
  parseUserAgent,
  USER_AGENT_PARSER_CONTRACT_VERSION,
  USER_AGENT_PARSER_LIMITS,
} from "../src/index.js";
import { USER_AGENT_FIXTURES } from "./fixtures/userAgents.js";
import sourceAudit from "./fixtures/userAgentSourceAudit.json" with { type: "json" };

describe("deterministic local user-agent parser", () => {
  it.each([
    [USER_AGENT_FIXTURES.chromeWindows, "Chrome", "126.0.0.0", "Windows", "10 or later"],
    [USER_AGENT_FIXTURES.edgeWindows, "Edge", "126.0.0.0", "Windows", "10 or later"],
    [USER_AGENT_FIXTURES.operaWindows, "Opera", "111.0.0.0", "Windows", "10 or later"],
    [USER_AGENT_FIXTURES.firefoxLinux, "Firefox", "127.0", "Linux", undefined],
    [USER_AGENT_FIXTURES.chromeOs, "Chrome", "126.0.0.0", "ChromeOS", undefined],
    [USER_AGENT_FIXTURES.safariMac, "Safari", "17.5", "macOS", "14.5"],
    [USER_AGENT_FIXTURES.safariIos, "Safari", "17.5", "iOS", "17.5"],
    [USER_AGENT_FIXTURES.samsungAndroid, "Samsung Internet", "25.0", "Android", "14"],
  ])(
    "parses representative browser and OS values",
    (value, browser, browserVersion, os, osVersion) => {
      expect(parseUserAgent(value)).toEqual({
        contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
        outcome: "parsed",
        confidence: "high",
        browser: { family: browser, version: browserVersion },
        os: { family: os, ...(osVersion ? { version: osVersion } : {}) },
        ...(os === "iOS" ? { device: { family: "iPhone", version: osVersion } } : {}),
      });
    },
  );

  it.each([
    [USER_AGENT_FIXTURES.googlebot, "Googlebot", "2.1"],
    [USER_AGENT_FIXTURES.bingbot, "Bingbot", "2.0"],
    [USER_AGENT_FIXTURES.duckDuckBot, "DuckDuckBot", "1.1"],
  ])("parses allowlisted bot forms", (value, family, version) => {
    expect(parseUserAgent(value)).toEqual({
      contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
      outcome: "parsed",
      confidence: "high",
      bot: { family, version },
    });
  });

  it("declines conflicting signals instead of choosing by order", () => {
    expect(parseUserAgent(`${USER_AGENT_FIXTURES.chromeWindows} Firefox/127.0`)).toMatchObject({
      outcome: "ambiguous",
      confidence: "none",
      reason: "conflicting-browser-signals",
    });
    expect(parseUserAgent(`${USER_AGENT_FIXTURES.googlebot} bingbot/2.0`)).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-bot-signals",
    });
    expect(parseUserAgent("Client/1.0 (Windows NT 10.0; Android 14)")).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-os-signals",
    });
    expect(parseUserAgent(`${USER_AGENT_FIXTURES.chromeWindows} Chrome/125.0.0.0`)).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-versions",
    });
  });

  it("retains bounded alternatives and conflicting versions for honest presentation", () => {
    expect(parseUserAgent("Googlebot/2.1 bingbot/2.0")).toMatchObject({
      outcome: "ambiguous",
      alternatives: { bots: [{ family: "Googlebot" }, { family: "Bingbot" }] },
    });
    expect(parseUserAgent(`${USER_AGENT_FIXTURES.chromeWindows} Chrome/125.0.0.0`)).toMatchObject({
      outcome: "ambiguous",
      alternatives: {
        browsers: [{ family: "Chrome", versions: ["126.0.0.0", "125.0.0.0"] }],
      },
    });
    expect(
      parseUserAgent(`${USER_AGENT_FIXTURES.chromeWindows} ${"x".repeat(4100)}`),
    ).toMatchObject({ outcome: "parsed", browser: { family: "Chrome" } });
  });

  it.each([
    ["", "empty"],
    ["not a user agent", "malformed"],
    ["UnreviewedClient/8.8.0", "unsupported"],
    ["Mozilla/5.0\u0000 Chrome/126.0", "malformed"],
  ])("returns an explicit unknown outcome for malformed or unsupported input", (value, reason) => {
    expect(parseUserAgent(value)).toMatchObject({
      outcome: "unknown",
      confidence: "none",
      reason,
    });
  });

  it("refuses oversized input before parsing attacker-controlled tokens", () => {
    const oversized = `Mozilla/5.0 ${"A".repeat(USER_AGENT_PARSER_LIMITS.inputBytes)}`;
    expect(parseUserAgent(oversized)).toMatchObject({
      outcome: "unknown",
      reason: "oversized",
    });
    expect(parseUserAgent("X/1 ".repeat(65))).toMatchObject({
      outcome: "unknown",
      reason: "oversized",
    });
  });

  it("does not reflect hostile product names or comments", () => {
    const result = parseUserAgent("AttackerProduct/1.0 (<script>alert(1)</script>)");
    expect(result).toEqual({
      contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
      outcome: "unknown",
      confidence: "none",
      reason: "unsupported",
    });
    expect(JSON.stringify(result)).not.toContain("script");
  });

  it.each(sourceAudit)("identifies reviewed $id source-list client", ({ value, expected }) => {
    const result = parseUserAgent(value);
    expect(result.outcome).toBe("parsed");
    if (result.outcome !== "parsed") throw new Error("missing parsed client");
    const client = result.bot ?? result.browser;
    const host = result.bot ? undefined : (result.device?.family ?? result.os?.family);
    expect(
      `${client?.family}${client?.version ? ` ${client.version.split(".")[0]}` : ""}${host ? ` on ${host}` : ""}`,
    ).toBe(expected);
  });

  it("does not treat a product substring as a supported client", () => {
    for (const value of [
      "FakeChrome/120.0.0.0",
      "FakeTrident/7.0",
      "FakeMSIE 10.0 X/1",
      "Version/10.0 FakeSafari/600",
      "Bravery/1.0",
      "X/1 Brave marketing",
      "Client/1.0 (MyCrOS 1.0)",
      "Client/1.0 (FakeMacintosh)",
    ]) {
      expect(parseUserAgent(value)).toMatchObject({ outcome: "unknown" });
    }
  });
});

describe("security and automation identities", () => {
  it.each([
    ["sqlmap/1.9.10 (https://sqlmap.org)", "sqlmap"],
    ["Mozilla/5.0 (Nikto/2.5.0)", "Nikto"],
    ["Fuzz Faster U Fool v2.1.0-dev", "ffuf"],
    ["gobuster/3.8", "gobuster"],
    ["Nuclei/3.4", "Nuclei"],
    ["Burp Suite/2026.10", "Burp Suite"],
    ["BurpSuite/2026.10", "Burp Suite"],
    ["TruffleHog", "TruffleHog"],
    ["TruffleHog audit-team", "TruffleHog"],
    ["TruffleHog/3.95", "TruffleHog"],
    ["Scrapy/2.13 (+https://scrapy.org)", "Scrapy"],
    ["curl/8.12", "curl"],
    ["Wget/1.21", "Wget"],
    ["HTTPie/3.2", "HTTPie"],
    ["python-requests/2.32", "python-requests"],
    ["DuckAssistBot/1.2", "DuckAssistBot"],
    ["Amazonbot/0.1", "Amazonbot"],
    ["CCBot/2.0", "CCBot"],
  ])("recognizes %s", (value, family) => {
    expect(parseUserAgent(value)).toMatchObject({
      outcome: "parsed",
      bot: { family },
    });
  });
  it("preserves conflicting tool and distribution claims", () => {
    expect(parseUserAgent("sqlmap/1.9 gobuster/3.8")).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-bot-signals",
    });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Kali; Parrot) Firefox/140.0")).toMatchObject({
      outcome: "ambiguous",
      reason: "conflicting-os-signals",
    });
  });
  it.each([
    ["Kali", "Kali Linux"],
    ["Parrot", "Parrot OS"],
  ])("refines explicit %s", (token, family) => {
    expect(parseUserAgent(`Mozilla/5.0 (X11; Linux; ${token}) Firefox/140.0`)).toMatchObject({
      outcome: "parsed",
      os: { family },
    });
  });
  it("keeps generic browsers and non-boundary substrings unclassified", () => {
    expect(parseUserAgent("Mozilla/5.0 (X11; Linux) Chrome/140.0")).toMatchObject({
      outcome: "parsed",
      browser: { family: "Chrome" },
      os: { family: "Linux" },
    });
    expect(parseUserAgent("FakeTruffleHog/1.0")).toMatchObject({
      outcome: "unknown",
    });
    expect(parseUserAgent("TruffleHogger/1.0")).toMatchObject({
      outcome: "unknown",
    });
  });
});
