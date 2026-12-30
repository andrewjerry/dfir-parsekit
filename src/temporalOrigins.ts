import {
  type ParsedTemporalInstant,
  parseTemporalCandidate,
  type TemporalCandidate,
  type TemporalEpochOrigin,
  type TemporalEpochUnit,
  type TemporalParseResult,
} from "./temporal.js";

import {
  daysSinceUnixEpoch,
  NANOSECONDS_PER_DAY,
} from "./temporalGregorian.js";

const SECOND = 1_000_000_000n;
const HFS_PLUS_OFFSET = 2_082_844_800n;
const GREGORIAN_OFFSET = 62_135_596_800n;
const FILETIME_OFFSET = 11_644_473_600n;
const MIN_INFERRED = 946_684_800n * SECOND;
const MAX_INFERRED = 2_208_988_800n * SECOND;
const MIN_FORMATTABLE_INSTANT = BigInt(daysSinceUnixEpoch(1, 1, 1)) * NANOSECONDS_PER_DAY;
const MAX_FORMATTABLE_INSTANT =
  BigInt(daysSinceUnixEpoch(9_999, 12, 31) + 1) * NANOSECONDS_PER_DAY - 1n;
const INTEGER = /^-?(?:0|[1-9]\d*)$/u;

function unitFor(
  digits: number,
  origin: TemporalEpochOrigin,
): {
  readonly unit: TemporalEpochUnit;
  readonly multiplier: bigint;
  readonly fractionalDigits: 0 | 3 | 6 | 7 | 9;
} | null {
  if (origin === "hfs_plus" || origin === "gregorian")
    return { unit: "seconds", multiplier: SECOND, fractionalDigits: 0 };
  if (origin === "webkit" || origin === "filetime")
    return {
      unit: "hundred_nanoseconds",
      multiplier: 100n,
      fractionalDigits: 7,
    };
  if (digits <= 10) return { unit: "seconds", multiplier: SECOND, fractionalDigits: 0 };
  if (digits <= 13)
    return {
      unit: "milliseconds",
      multiplier: 1_000_000n,
      fractionalDigits: 3,
    };
  if (digits <= 16) return { unit: "microseconds", multiplier: 1_000n, fractionalDigits: 6 };
  if (digits <= 19) return { unit: "nanoseconds", multiplier: 1n, fractionalDigits: 9 };
  return null;
}

function offsetFor(origin: TemporalEpochOrigin): bigint {
  if (origin === "hfs_plus") return HFS_PLUS_OFFSET;
  if (origin === "gregorian") return GREGORIAN_OFFSET;
  if (origin === "webkit" || origin === "filetime") return FILETIME_OFFSET;
  return 0n;
}

function customEpoch(
  candidate: Extract<
    TemporalCandidate,
    { family: "labelled_unix_epoch" | "explicit_unix_epoch" | "inferred_epoch" }
  >,
): TemporalParseResult {
  const text = candidate.text.trim();
  if (!INTEGER.test(text) || text === "-0")
    return {
      status: "refused",
      family: candidate.family,
      reason: "noncanonical_epoch",
    };
  const digits = text.startsWith("-") ? text.slice(1) : text;
  if (digits.length > 19 || (candidate.family === "labelled_unix_epoch" && digits.length < 10))
    return {
      status: "refused",
      family: candidate.family,
      reason: "ambiguous_epoch_unit",
    };
  const origin = candidate.epochOrigin ?? "unix";
  const inference = unitFor(digits.length, origin);
  if (!inference)
    return {
      status: "refused",
      family: candidate.family,
      reason: "ambiguous_epoch_unit",
    };
  const epochNanoseconds = BigInt(text) * inference.multiplier - offsetFor(origin) * SECOND;
  if (
    epochNanoseconds < MIN_FORMATTABLE_INSTANT ||
    epochNanoseconds > MAX_FORMATTABLE_INSTANT ||
    (candidate.family === "inferred_epoch" &&
      (epochNanoseconds < MIN_INFERRED || epochNanoseconds > MAX_INFERRED))
  )
    return {
      status: "refused",
      family: candidate.family,
      reason: "outside_supported_range",
    };
  const value: ParsedTemporalInstant = {
    kind: "instant",
    family: candidate.family,
    text: candidate.text,
    epochNanoseconds,
    secondsPresent: true,
    fractionalDigits: inference.fractionalDigits,
    epochUnit: inference.unit,
    epochOrigin: origin,
  };
  return { status: "accepted", value };
}

/** Ambient epoch admission with bounded inference across Unix, HFS+, Gregorian, WebKit, and FILETIME origins. */
export function parseAmbientTemporalCandidate(candidate: TemporalCandidate): TemporalParseResult {
  if (candidate.family === "rfc3339_instant" || candidate.family === "log_timestamp")
    return parseTemporalCandidate(candidate);
  if (candidate.family === "calendar_date") return parseTemporalCandidate(candidate);
  const epochCandidate = candidate as Extract<
    TemporalCandidate,
    { family: "labelled_unix_epoch" | "explicit_unix_epoch" | "inferred_epoch" }
  >;
  if (
    (epochCandidate.epochOrigin ?? "unix") === "unix" &&
    epochCandidate.family !== "inferred_epoch"
  ) {
    const result = parseTemporalCandidate(epochCandidate);
    if (result.status === "accepted" && result.value.kind === "instant")
      return {
        status: "accepted",
        value: { ...result.value, epochOrigin: "unix" },
      };
    return result;
  }
  return customEpoch(epochCandidate);
}
