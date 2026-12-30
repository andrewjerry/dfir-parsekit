# dfir-parsekit

[![CI](https://github.com/andrewjerry/dfir-parsekit/actions/workflows/ci.yml/badge.svg)](https://github.com/andrewjerry/dfir-parsekit/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/dfir-parsekit)](https://www.npmjs.com/package/dfir-parsekit)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](https://nodejs.org)

Zero-dependency TypeScript library for strict DFIR timestamp math, conservative Base64 recognition, and security-focused User-Agent parsing in Node.js and browsers.

## Quickstart

```sh
npm install dfir-parsekit
```

```js
import { parseAmbientTemporalCandidate, presentTemporal } from "dfir-parsekit/temporal";
import { recognizeBase64Text } from "dfir-parsekit/base64";
import { parseUserAgent } from "dfir-parsekit/user-agent";

const filetime = parseAmbientTemporalCandidate({
  family: "explicit_unix_epoch",
  text: "133500000000000000",
  epochOrigin: "filetime",
});
const presented = presentTemporal(filetime.value, {
  profile: { zone: "utc", format: "iso_8601" },
  referenceEpochNanoseconds: 1705600000000000000n,
});
const decoded = recognizeBase64Text("cG93ZXJzaGVsbC5leGUgLU5vUHJvZmlsZSAtQ29tbWFuZCB3aG9hbWk=");
const ua = parseUserAgent("sqlmap/1.9.10 (https://example.com)");
console.log(JSON.stringify({ filetimeIso: presented.absolute.text, base64: decoded, userAgent: ua }, null, 2));
```

Verified output (`npm run quickstart`):

```json
{
  "filetimeIso": "2024-01-17T21:20:00.0000000Z",
  "base64": "powershell.exe -NoProfile -Command whoami",
  "userAgent": {
    "contractVersion": "5",
    "outcome": "parsed",
    "confidence": "high",
    "bot": {
      "family": "sqlmap",
      "version": "1.9.10"
    }
  }
}
```

A self-contained static browser utility lives in `web/`. Run `npm run build:web` to emit it to `dist-web/` with zero external requests.

## Scope & Non-Goals

**Does**
- Performs 64-bit `BigInt` nanosecond epoch math across Unix, HFS+, Gregorian, WebKit, and Windows FILETIME origins alongside strict RFC 3339 and log timestamp parsing.
- Decodes Base64/Base64url safely with UTF-8 validation, control-byte rejection, canonical round-trip checks, and bigram plausibility gating for ambient text scanning.
- Parses User-Agent strings against a bounded, code-reviewed catalog covering browsers, crawlers, automation clients, and offensive scanners (`sqlmap`, `Nikto`, `ffuf`, `gobuster`, `Nuclei`, `Burp Suite`, `TruffleHog`).

**Does not**
- Read host clocks, ambient browser timezones, network resources, or external databases; all context must be supplied explicitly by the caller.
- Guess or silently resolve ambiguous DST gaps/folds, leap seconds, `-00:00` offsets, or conflicting browser/bot/OS User-Agent signals.
- Execute, evaluate, or trust decoded commands, URLs, JSON payloads, or reflected User-Agent strings.

## Design Notes

- **Fail-closed parsing:** Ambiguous civil times, out-of-range epoch origins outside years `0001..9999`, malformed padding, nonzero unused Base64 bits, and conflicting User-Agent tokens return explicit refusal/ambiguous outcomes rather than falling back to host-dependent `Date.parse` or order-based guessing.
- **Zero runtime dependencies & bounded inputs:** Enforces strict input byte limits (64 KiB local tools, 16 KiB ambient Base64 and User-Agent inputs, 64 product tokens) to avoid unbounded memory or regex work on untrusted log text.
- **Subpath tree-shaking:** Exports `.`, `./temporal`, `./base64`, and `./user-agent` with `"sideEffects": false` so browser bundles only pull in the modules they use.

## Status

Active v0.x — APIs may shift before v1.0.

## License

Licensed under the [Apache License 2.0](LICENSE).
