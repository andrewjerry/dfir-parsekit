# dfir-parsekit

[![CI](https://github.com/andrewjerry/dfir-parsekit/actions/workflows/ci.yml/badge.svg)](https://github.com/andrewjerry/dfir-parsekit/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/andrewjerry/dfir-parsekit)](https://github.com/andrewjerry/dfir-parsekit/releases)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-339933.svg)](package.json)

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

Output from `npm run quickstart`:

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

Try the [live browser demo](https://andrewjerry.github.io/dfir-parsekit/) (runs locally in your tab with zero external requests). The source lives in `web/`; run `npm run build:web` to emit it to `dist-web/`.

## What It Parses

- 64-bit `BigInt` nanosecond epoch math across Unix, HFS+, Gregorian, WebKit, and Windows FILETIME origins alongside strict RFC 3339 and log timestamp parsing.
- Base64/Base64url decoding with UTF-8 validation, control-byte rejection, canonical round-trip checks, and bigram plausibility gating for ambient text scanning.
- User-Agent strings matched against a bounded, code-reviewed catalog covering browsers, crawlers, automation clients, and offensive scanners (`sqlmap`, `Nikto`, `ffuf`, `gobuster`, `Nuclei`, `Burp Suite`, `TruffleHog`).

All inputs and context must be supplied explicitly. Host clocks, browser timezones, network calls, guessing ambiguous DST gaps/folds or conflicting User-Agent signals, and executing decoded payloads are intentionally left out.

## Design Notes

- **Fail-closed parsing:** Ambiguous civil times, out-of-range epoch origins outside years `0001..9999`, malformed padding, nonzero unused Base64 bits, and conflicting User-Agent tokens return explicit refusal/ambiguous outcomes rather than falling back to host-dependent `Date.parse` or order-based guessing.
- **Bounded inputs:** Enforces strict input byte limits (64 KiB local tools, 16 KiB ambient Base64 and User-Agent inputs, 64 product tokens) to avoid unbounded memory or regex work on untrusted log text.
- **Subpath tree-shaking:** Exports `.`, `./temporal`, `./base64`, and `./user-agent` with `"sideEffects": false` so browser bundles only pull in the modules they use.

## Related

- [`ioc-scan`](https://github.com/andrewjerry/ioc-scan): strict IOC observable extraction, refanging, and false-positive suppression.

## Status

Pre-1.0 (`v0.x`). APIs may change before `v1.0`.

## License

Licensed under the [Apache License 2.0](LICENSE).
