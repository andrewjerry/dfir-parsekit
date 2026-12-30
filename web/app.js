import {
  decodeBase64,
  parseAmbientTemporalCandidate,
  parseTemporalCandidate,
  parseUserAgent,
  presentTemporal,
  recognizeBase64Text,
} from "./lib/index.js";

const temporalFamily = document.getElementById("temporal-family");
const temporalZone = document.getElementById("temporal-zone");
const temporalInput = document.getElementById("temporal-input");
const temporalOutput = document.getElementById("temporal-output");

const base64Input = document.getElementById("base64-input");
const base64Output = document.getElementById("base64-output");

const uaInput = document.getElementById("ua-input");
const uaOutput = document.getElementById("ua-output");

function setOutput(element, text) {
  if (element) element.textContent = text;
}

function nowEpochNanoseconds() {
  return BigInt(Date.now()) * 1_000_000n;
}

function formatTemporal(raw) {
  const text = raw.trim();
  if (!text) return "Enter a timestamp above.";
  const family = temporalFamily?.value ?? "auto";
  const zoneInput = (temporalZone?.value ?? "UTC").trim() || "UTC";
  const referenceEpochNanoseconds = nowEpochNanoseconds();
  const context = { sourceZone: zoneInput, referenceEpochNanoseconds };

  let parsed;
  if (family === "filetime" || family === "webkit" || family === "hfs_plus" || family === "gregorian") {
    parsed = parseAmbientTemporalCandidate({
      family: "explicit_unix_epoch",
      text,
      epochOrigin: family,
    });
  } else if (family === "rfc3339_instant") {
    parsed = parseTemporalCandidate({ family: "rfc3339_instant", text });
  } else if (family === "explicit_unix_epoch") {
    parsed = parseTemporalCandidate({ family: "explicit_unix_epoch", text });
  } else if (family === "log_timestamp") {
    parsed = parseTemporalCandidate({ family: "log_timestamp", text, context });
  } else {
    parsed = parseTemporalCandidate({ family: "rfc3339_instant", text });
    if (parsed.status === "refused") {
      parsed = parseTemporalCandidate({ family: "explicit_unix_epoch", text });
    }
    if (parsed.status === "refused") {
      parsed = parseTemporalCandidate({ family: "log_timestamp", text, context });
    }
  }

  if (parsed.status === "refused") {
    return `Refused (${parsed.family}): ${parsed.reason}`;
  }

  const profile =
    zoneInput.toUpperCase() === "UTC"
      ? { zone: "utc", format: "iso_8601" }
      : { zone: "browser_local", format: "iso_8601" };

  const presented = presentTemporal(parsed.value, {
    profile,
    ...(profile.zone === "browser_local" ? { browserZone: zoneInput } : {}),
    referenceEpochNanoseconds,
  });

  if (presented.status === "refused") {
    return `Presentation refused: ${presented.reason}`;
  }

  const lines = [
    `Absolute: ${presented.absolute.text}`,
    `Relative: ${presented.relative.text}`,
    `Family:   ${presented.source.family}`,
    `Epoch ns: ${parsed.value.kind === "instant" ? parsed.value.epochNanoseconds.toString() : "n/a"}`,
  ];
  if ("epochOrigin" in presented.source && presented.source.epochOrigin) {
    lines.push(`Origin:   ${presented.source.epochOrigin}`);
  }
  if ("epochUnit" in presented.source) {
    lines.push(`Unit:     ${presented.source.epochUnit}`);
  }
  if ("assumptions" in presented.source && presented.source.assumptions.length > 0) {
    lines.push(`Assumed:  ${presented.source.assumptions.join(", ")}`);
  }
  return lines.join("\n");
}

function formatBase64(raw) {
  const text = raw.trim();
  if (!text) return "Enter a Base64 or Base64url string above.";
  const explicit = decodeBase64(text);
  const ambient = recognizeBase64Text(text);
  if (!explicit.ok) {
    return `Refused: ${explicit.error}\nAmbient admission: false`;
  }
  return [
    `Decoded:           ${explicit.output}`,
    `Ambient admission: ${ambient !== null ? "true (canonical + plausible/structured)" : "false (low plausibility or non-canonical)"}`,
  ].join("\n");
}

function formatUserAgent(raw) {
  const text = raw.trim();
  if (!text) return "Enter a User-Agent string above.";
  const result = parseUserAgent(text);
  return JSON.stringify(result, null, 2);
}

function updateTemporal() {
  setOutput(temporalOutput, formatTemporal(temporalInput?.value ?? ""));
}

function updateBase64() {
  setOutput(base64Output, formatBase64(base64Input?.value ?? ""));
}

function updateUserAgent() {
  setOutput(uaOutput, formatUserAgent(uaInput?.value ?? ""));
}

temporalFamily?.addEventListener("change", updateTemporal);
temporalZone?.addEventListener("input", updateTemporal);
temporalInput?.addEventListener("input", updateTemporal);
base64Input?.addEventListener("input", updateBase64);
uaInput?.addEventListener("input", updateUserAgent);
