import { recognizeBase64Text } from "./lib/base64Recognition.js";
import { decodeBase64 } from "./lib/encoding.js";
import { parseTemporalCandidate, presentTemporal } from "./lib/temporal.js";
import { zonedFieldsFromEpochNanoseconds } from "./lib/temporalGregorian.js";
import { parseAmbientTemporalCandidate } from "./lib/temporalOrigins.js";
import { parseUserAgent } from "./lib/userAgent.js";

const zoneError = "Use UTC or an IANA time zone such as America/New_York.";
const names = {
  filetime: "Windows FILETIME",
  webkit: "WebKit",
  hfs_plus: "HFS+",
  gregorian: "Gregorian",
  unix: "Unix epoch",
  log: "Log timestamp",
  rfc3339: "RFC 3339",
};

function refused(label, reason, details = {}) {
  return { label: label + " · Refused", value: reason, details, issue: true };
}

function timestamp(text, format, context, inferred = false) {
  const label = inferred ? "FILETIME / WebKit · Inferred" : names[format];
  let parsed;
  if (format === "log") {
    if (context.sourceZone !== "UTC" && !zonedFieldsFromEpochNanoseconds(context.referenceEpochNanoseconds, context.sourceZone)) {
      return refused(label, zoneError, { Reason: "invalid_browser_zone" });
    }
    parsed = parseTemporalCandidate({ family: "log_timestamp", text, context });
  } else if (format === "rfc3339") {
    parsed = parseTemporalCandidate({ family: "rfc3339_instant", text });
  } else {
    parsed = parseAmbientTemporalCandidate({
      family: inferred ? "inferred_epoch" : "explicit_unix_epoch",
      epochOrigin: format,
      text,
    });
  }

  if (parsed.status === "refused") {
    if (inferred) return timestamp(text, "unix", context);
    const reason = parsed.reason;
    const messages = {
      ambiguous_civil_time: "This local time falls in a DST gap or overlap. Include an offset.",
      invalid_syntax: "Check the timestamp or choose a different format.",
      missing_temporal_context: "Include a year and a valid time zone.",
      noncanonical_epoch: "Use a decimal integer without leading zeros.",
    };
    return refused(label, messages[reason] ?? reason.replaceAll("_", " "), { Reason: reason });
  }

  const zone = context.sourceZone;
  const presented = presentTemporal(parsed.value, {
    profile: { zone: zone.toUpperCase() === "UTC" ? "utc" : "browser_local", format: "iso_8601" },
    browserZone: zone,
    referenceEpochNanoseconds: context.referenceEpochNanoseconds,
  });
  if (presented.status === "refused") {
    const reason = presented.reason;
    const message = reason === "invalid_browser_zone" ? zoneError : reason.replaceAll("_", " ");
    return refused(label, message, { Reason: reason });
  }

  const source = presented.source;
  const details = {
    "Unix ns": parsed.value.epochNanoseconds.toString(),
    Relative: presented.relative.text,
    Family: source.family,
  };
  if (source.epochUnit) {
    details.Origin = inferred ? "FILETIME or WebKit (1601)" : names[format];
    details.Unit = source.epochUnit === "hundred_nanoseconds" ? "100 ns" : source.epochUnit;
  }
  if (source.format) details.Format = source.format;
  if (source.assumptions?.length) details.Assumptions = source.assumptions.join(", ");
  return { label, value: presented.absolute.text, details };
}

function base64(text, explicit) {
  const recognized = recognizeBase64Text(text);
  if (recognized !== null) {
    return { label: "Base64", value: recognized, details: { "Ambient match": "Yes", Encoding: "UTF-8" } };
  }
  const decoded = decodeBase64(text);
  if (!decoded.ok) return refused("Base64", decoded.error, { "Ambient match": "No" });
  if (!explicit) {
    return refused("Base64", "No ambient match. Prefix this line with “Base64:” to decode it explicitly.", {
      "Ambient match": "No",
    });
  }
  return {
    label: "Base64 · Explicit only",
    value: decoded.output,
    details: { "Ambient match": "No", Encoding: "UTF-8" },
  };
}

function userAgent(result) {
  if (result.outcome !== "parsed") {
    const reason = result.reason.replaceAll("-", " ");
    const value = result.outcome === "ambiguous" ? "Ambiguous match (" + reason + ")." : "No match (" + reason + ").";
    return refused("User-Agent", value, result);
  }
  const products = {};
  const fields = { Bot: result.bot, Browser: result.browser, OS: result.os, Device: result.device };
  for (const [key, product] of Object.entries(fields)) {
    if (product) products[key] = [product.family, product.version].filter(Boolean).join(" ");
  }
  return {
    label: "User-Agent · " + Object.keys(products)[0],
    value: Object.values(products).join(" · "),
    details: { ...products, Confidence: result.confidence, Contract: result.contractVersion },
  };
}

export function parseLine(text, format, context) {
  if (format === "base64" || (format === "auto" && /^base64:/i.test(text))) {
    return base64(text.replace(/^base64:\s*/i, ""), true);
  }
  if (format === "ua" || (format === "auto" && /^user-agent:/i.test(text))) {
    return userAgent(parseUserAgent(text.replace(/^user-agent:\s*/i, "")));
  }
  if (format !== "auto") return timestamp(text, format, context);

  // Named origins let one batch contain epochs that cannot be distinguished by digits alone.
  const prefix = /^(filetime|webkit|unix|hfs\+|gregorian):\s*/i.exec(text);
  if (prefix) {
    const name = prefix[1].toLowerCase();
    return timestamp(text.slice(prefix[0].length), name === "hfs+" ? "hfs_plus" : name, context);
  }
  if (/^\d{18}$/.test(text)) return timestamp(text, "filetime", context, true);
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return timestamp(text, "unix", context);
  if (/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(text)) return timestamp(text, "rfc3339", context);

  const agent = parseUserAgent(text);
  if (agent.outcome !== "unknown") return userAgent(agent);
  if (/^[A-Za-z0-9+/_-]+=*$/.test(text)) return base64(text, false);
  if (text.includes(":")) return timestamp(text, "log", context);
  if (text.includes("/")) return userAgent(agent);
  return refused("Unknown", "Choose a format or check the input.");
}
