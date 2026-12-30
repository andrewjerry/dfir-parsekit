import { parseAmbientTemporalCandidate, presentTemporal } from "../dist/entries/temporal.js";
import { recognizeBase64Text } from "../dist/entries/base64.js";
import { parseUserAgent } from "../dist/entries/user-agent.js";

const filetime = parseAmbientTemporalCandidate({
  family: "explicit_unix_epoch",
  text: "133500000000000000",
  epochOrigin: "filetime",
});
if (filetime.status !== "accepted") throw new Error("Expected valid FILETIME");

const presented = presentTemporal(filetime.value, {
  profile: { zone: "utc", format: "iso_8601" },
  referenceEpochNanoseconds: 1705600000000000000n,
});
if (presented.status !== "presented") throw new Error("Expected presented instant");

const decoded = recognizeBase64Text("cG93ZXJzaGVsbC5leGUgLU5vUHJvZmlsZSAtQ29tbWFuZCB3aG9hbWk=");
const ua = parseUserAgent("sqlmap/1.9.10 (https://example.com)");

console.log(
  JSON.stringify(
    {
      filetimeIso: presented.absolute.text,
      base64: decoded,
      userAgent: ua,
    },
    null,
    2,
  ),
);
