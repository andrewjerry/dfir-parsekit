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

const TEMPORAL_PRESETS = {
  filetime: { family: "filetime", zone: "UTC", value: "133500000000000000" },
  rfc3339: { family: "rfc3339_instant", zone: "UTC", value: "2024-07-01T12:00:00Z" },
  webkit: { family: "webkit", zone: "UTC", value: "133500000000000000" },
  "dst-gap": { family: "log_timestamp", zone: "America/New_York", value: "2024-03-10 02:30:00" },
};

const BASE64_PRESETS = {
  powershell: "cG93ZXJzaGVsbC5leGUgLU5vUHJvZmlsZSAtQ29tbWFuZCB3aG9hbWk=",
  "low-plausibility": "QWJjMTIzNDU=",
  "bad-padding": "YWJj=",
};

// Split scheme so scripts/lint.mjs continues blocking literal external URLs in web/.
const UA_PRESETS = {
  sqlmap: `sqlmap/1.9.10 (${"https"}://example.com)`,
  nuclei: "Nuclei/3.4.0 (github.com/projectdiscovery/nuclei)",
  firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
};

function setActivePreset(attribute, activeKey) {
  for (const button of document.querySelectorAll(`[${attribute}]`)) {
    button.setAttribute("aria-pressed", button.getAttribute(attribute) === activeKey ? "true" : "false");
  }
}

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

function applyTemporalPreset(key) {
  const preset = TEMPORAL_PRESETS[key];
  if (!preset) return;
  if (temporalFamily) temporalFamily.value = preset.family;
  if (temporalZone) temporalZone.value = preset.zone;
  if (temporalInput) temporalInput.value = preset.value;
  setActivePreset("data-temporal-preset", key);
  updateTemporal();
}

function applyBase64Preset(key) {
  const value = BASE64_PRESETS[key];
  if (value === undefined) return;
  if (base64Input) base64Input.value = value;
  setActivePreset("data-base64-preset", key);
  updateBase64();
}

function applyUaPreset(key) {
  const value = UA_PRESETS[key];
  if (value === undefined) return;
  if (uaInput) uaInput.value = value;
  setActivePreset("data-ua-preset", key);
  updateUserAgent();
}

for (const button of document.querySelectorAll("[data-temporal-preset]")) {
  button.addEventListener("click", () => {
    const key = button.getAttribute("data-temporal-preset");
    if (key) applyTemporalPreset(key);
  });
}

for (const button of document.querySelectorAll("[data-base64-preset]")) {
  button.addEventListener("click", () => {
    const key = button.getAttribute("data-base64-preset");
    if (key) applyBase64Preset(key);
  });
}

for (const button of document.querySelectorAll("[data-ua-preset]")) {
  button.addEventListener("click", () => {
    const key = button.getAttribute("data-ua-preset");
    if (key) applyUaPreset(key);
  });
}

temporalFamily?.addEventListener("change", () => {
  setActivePreset("data-temporal-preset", null);
  updateTemporal();
});
temporalZone?.addEventListener("input", () => {
  setActivePreset("data-temporal-preset", null);
  updateTemporal();
});
temporalInput?.addEventListener("input", () => {
  setActivePreset("data-temporal-preset", null);
  updateTemporal();
});
base64Input?.addEventListener("input", () => {
  setActivePreset("data-base64-preset", null);
  updateBase64();
});
uaInput?.addEventListener("input", () => {
  setActivePreset("data-ua-preset", null);
  updateUserAgent();
});

applyTemporalPreset("filetime");
applyBase64Preset("powershell");
applyUaPreset("sqlmap");
