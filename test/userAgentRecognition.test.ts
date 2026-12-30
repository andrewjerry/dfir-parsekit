import { describe, expect, it } from "vitest";

import {
  detectUserAgentCandidates,
  recognizeUserAgentCandidates,
  USER_AGENT_PARSER_LIMITS,
} from "../src/index.js";
import { USER_AGENT_FIXTURES } from "./fixtures/userAgents.js";
import sourceAudit from "./fixtures/userAgentSourceAudit.json" with { type: "json" };

describe("browser-safe user-agent span recognition", () => {
  it.each(sourceAudit)("preserves the full audited $id span", ({ value }) => {
    expect(detectUserAgentCandidates(value)).toEqual([
      expect.objectContaining({ original: value, start: 0, end: value.length }),
    ]);
  });

  it.each(Object.entries(USER_AGENT_FIXTURES))(
    "recognizes a complete %s value as an exact original range",
    (_name, value) => {
      const candidates = detectUserAgentCandidates(value);
      expect(candidates).toHaveLength(1);
      expect(candidates[0]).toMatchObject({
        kind: "user_agent",
        original: value,
        start: 0,
        end: value.length,
      });
    },
  );

  it("recognizes embedded, uncertain, unknown and large values without consuming surrounding content", () => {
    const value = USER_AGENT_FIXTURES.chromeWindows;
    expect(detectUserAgentCandidates(`The browser used ${value}`)[0]).toMatchObject({
      original: value,
      start: 17,
    });
    expect(detectUserAgentCandidates(`${value} <script>alert(1)</script>`)[0]?.original).toBe(
      value,
    );
    expect(detectUserAgentCandidates(`"user_agent": "${value}",`)[0]?.original).toBe(value);
    for (const input of [
      `${value} Firefox/127.0`,
      value.replace("Win64; x64", "Android 14"),
      "Googlebot/2.1 bingbot/2.0",
      `${value} Chrome/125.0.0.0`,
      "curl/8.7.1",
      `${value} ${"x".repeat(4100)}`,
    ]) {
      expect(detectUserAgentCandidates(input)).toHaveLength(1);
    }
    expect(detectUserAgentCandidates("ordinary prose without any product")).toEqual([]);
  });

  it.each([
    "TruffleHog/3.95",
    "Fuzz Faster U Fool v2.1.0-dev",
    "Burp Suite/2026.10",
    "sqlmap/1.9 (https://sqlmap.org)",
    "gobuster/3.8",
    "Scrapy/2.13 (+https://scrapy.org)",
    "DuckAssistBot/1.2",
    "Nuclei/3.4",
  ])("preserves standalone and field spans for %s", (value) => {
    for (const text of [value, `user_agent: "${value}"`]) {
      const candidates = detectUserAgentCandidates(text);
      expect(candidates).toHaveLength(1);
      expect(candidates[0]).toMatchObject({
        original: value,
        parsed: { outcome: "parsed" },
      });
      expect(text.slice(candidates[0]?.start, candidates[0]?.end)).toBe(value);
    }
  });
  it("leaves named-tool prose and bare TruffleHog standalone lines alone", () => {
    for (const prose of [
      "TruffleHog",
      "TruffleHog audit-team",
      "TruffleHog Enterprise",
      "We use TruffleHog for auditing",
      "We use Fuzz Faster U Fool v2.1.0 for testing",
      "TruffleHog is a secret scanner",
      "TruffleHog Enterprise Pricing",
      "TruffleHog vs Gitleaks",
      "TruffleHog/docs",
    ]) {
      expect(detectUserAgentCandidates(prose)).toEqual([]);
    }
    for (const explicit of [
      'user_agent: "TruffleHog"',
      'user_agent: "TruffleHog audit-team"',
      "User-Agent: TruffleHog",
    ]) {
      expect(detectUserAgentCandidates(explicit)).toHaveLength(1);
      expect(detectUserAgentCandidates(explicit)[0]?.parsed).toMatchObject({
        outcome: "parsed",
        bot: { family: "TruffleHog" },
      });
    }
  });

  it.each([
    "TCP/443",
    "UDP/53",
    "HTTP/1.1",
    "HTTP/2",
    "HTTP/1.1 200 OK",
    "TLS/1.3",
    "SSL/3.0",
    "SSH/2.0",
    "pull/2697",
    "issues/1234",
    "api/1.2/users",
    "api/1.2/3.4",
    "CustomClient/3.2 is deprecated",
    "https://github.com/curl/curl",
    "https://github.com/sqlmapproject/sqlmap/wiki/usage",
    "https://github.com/ffuf/ffuf/blob/master/pkg/runner/simple.go",
    "https://github.com/OJ/gobuster/blob/master/cli/options.go",
    "https://github.com/curl/8.7.1",
    "curl/8.7.1/download",
    "Run my-curl/8.7.1 locally",
    "foo.curl/8.7.1",
    "example.com/1.2",
    "Use curl/wget or Burp/ZAP and sqlmap/nikto or nuclei/templates",
    "Every browser starts with Mozilla/5.0 for historical reasons.",
    "user_agent: string;",
    'user_agent: "-"',
    "user_agent: null,",
    'user_agent = req.headers.get("user-agent")',
  ])("ignores non-user-agent token or prose: %s", (text) => {
    expect(detectUserAgentCandidates(text)).toEqual([]);
  });

  it("stops user-agent spans before adjacent prose, protocol tokens, and sibling JSON fields", () => {
    expect(
      detectUserAgentCandidates("curl/8.7.1 and/or Wget/1.21").map(
        (candidate) => candidate.original,
      ),
    ).toEqual(["curl/8.7.1", "Wget/1.21"]);
    expect(
      detectUserAgentCandidates("curl/8.7.1 HTTP/1.1 200 OK").map(
        (candidate) => candidate.original,
      ),
    ).toEqual(["curl/8.7.1"]);
    expect(
      detectUserAgentCandidates(
        `${USER_AGENT_FIXTURES.chromeWindows} Mobile devices are supported`,
      ).map((candidate) => candidate.original),
    ).toEqual([USER_AGENT_FIXTURES.chromeWindows]);
    for (const trailing of ["8.8.8.8", "S-1-5-18", "CVE-2024-12345", "2024-03-10", "1700000000"]) {
      expect(
        detectUserAgentCandidates(`${USER_AGENT_FIXTURES.chromeWindows} ${trailing}`).map(
          (candidate) => candidate.original,
        ),
      ).toEqual([USER_AGENT_FIXTURES.chromeWindows]);
    }
    expect(
      detectUserAgentCandidates('"user_agent": "CustomApp", "ip": "8.8.8.8"').map(
        (candidate) => candidate.original,
      ),
    ).toEqual(["CustomApp"]);
  });

  it.each([
    ["sqlmap/1.9", "sqlmap"],
    ["Nikto/2.5", "Nikto"],
    ["nikto/2.5", "Nikto"],
    ["Nuclei/3.4", "Nuclei"],
    ["nuclei/3.4", "Nuclei"],
    ["TruffleHog audit-team", "TruffleHog"],
    ["Fuzz Faster U Fool v2.1.0", "ffuf"],
    ["Burp Suite/2026.10", "Burp Suite"],
    ["Slackbot-LinkExpanding 1.0", "Slackbot"],
  ])("returns exact original bytes and interpreted identity for %s", (value, family) => {
    const text = `before\nuser_agent: "${value}"\nafter`;
    const result = detectUserAgentCandidates(text);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "user_agent",
      original: value,
      start: 20,
      end: 20 + value.length,
      parsed: { contractVersion: "5", outcome: "parsed", bot: { family } },
    });
    expect(text.slice(result[0]?.start, result[0]?.end)).toBe(value);
  });

  it("preserves explicit-only discovery without broadening embedded prose", () => {
    for (const value of ["UnifiedPaths/1.0", "BingPreview/1.0", "msnbot-media/1.0"]) {
      expect(detectUserAgentCandidates(`ordinary prose ${value}`)).toEqual([]);
      expect(detectUserAgentCandidates(`user_agent: "${value}"`)[0]?.parsed.outcome).toBe("parsed");
    }
  });

  it("retains uncertainty and unsupported client spans", () => {
    expect(detectUserAgentCandidates("Googlebot/2.1 bingbot/2.0")[0]).toMatchObject({
      original: "Googlebot/2.1 bingbot/2.0",
      parsed: {
        outcome: "ambiguous",
        confidence: "none",
        reason: "conflicting-bot-signals",
      },
    });
    expect(detectUserAgentCandidates("CustomClient/3.2")).toEqual([]);
    expect(detectUserAgentCandidates('user_agent: "CustomClient/3.2"')[0]).toMatchObject({
      original: "CustomClient/3.2",
      parsed: { outcome: "unknown", confidence: "none", reason: "unsupported" },
    });
  });

  it("refuses oversized bytes and product counts through the discovery interface", () => {
    expect(
      detectUserAgentCandidates(
        `user_agent: "${"x".repeat(USER_AGENT_PARSER_LIMITS.inputBytes + 1)}"`,
      ),
    ).toEqual([]);
    expect(
      detectUserAgentCandidates(
        `Mozilla/5.0 ${"X/1 ".repeat(USER_AGENT_PARSER_LIMITS.productTokens)}`,
      ),
    ).toEqual([]);
    expect(
      detectUserAgentCandidates(
        `user_agent: "${"é".repeat(USER_AGENT_PARSER_LIMITS.inputBytes / 2 + 1)}"`,
      ),
    ).toEqual([]);
  });

  it("does not absorb malformed tails or reflect markup into identity output", () => {
    for (const suffix of ["\u0000 Chrome/126.0", ` (${"(".repeat(9)}bad${")".repeat(10)}`]) {
      const candidates = detectUserAgentCandidates(`Mozilla/5.0${suffix}`);
      expect(candidates[0]?.original).toBe("Mozilla/5.0");
      expect(candidates[0]?.parsed).toMatchObject({
        outcome: "unknown",
        reason: "unsupported",
      });
    }
    const candidate = detectUserAgentCandidates(
      'user_agent: "CustomClient/3.2 (<script>alert(1)</script>)"',
    )[0];
    expect(candidate?.original).toBe("CustomClient/3.2 (<script>alert(1)</script>)");
    expect(JSON.stringify(candidate?.parsed)).not.toContain("script");
  });
});

it("returns pure bounded refusal diagnostics alongside unchanged candidate values", () => {
  const text = `User-Agent: ${"x".repeat(USER_AGENT_PARSER_LIMITS.inputBytes + 1)}`;
  const result = recognizeUserAgentCandidates(text);
  expect(result.candidates).toEqual([]);
  expect(result.diagnostics).toMatchObject({ attempts: 1, inputLimited: 1 });
  expect(
    Object.values(result.diagnostics).every((value) => Number.isSafeInteger(value) && value >= 0),
  ).toBe(true);
  expect(JSON.stringify(result.diagnostics)).not.toContain("User-Agent");
});

it("suppresses robots.txt wildcard, prose descriptions, and non-UA server/protocol/branch tokens", () => {
  expect(
    recognizeUserAgentCandidates(
      [
        "User-agent: *",
        "user_agent: Identifies the client making the request",
        "nginx/1.25.3",
        "STIX/2.1",
        "release/1.2.0",
      ].join("\n"),
    ).candidates,
  ).toEqual([]);
});
