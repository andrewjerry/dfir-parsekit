# dfir-parsekit

Zero-dependency DFIR timestamp, conservative Base64, and offensive User-Agent parsing toolkit.

**Target format:** TypeScript ESM / npm package + static browser utility

## Planned Capabilities

- 64-bit BigInt nanosecond epoch math across Unix, HFS+, Gregorian, WebKit, and FILETIME
- Explicit refusal on DST gap/fold ambiguities instead of host-dependent `Date.parse`
- Canonical Base64 round-trip verification with bigram plausibility filtering
- Security-focused User-Agent parser flagging offensive scanners and tooling

## Status

Repository scaffolded. Code extraction, test suites, and initial `v0.1.0` release are in progress.

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Andrew Jerry.
