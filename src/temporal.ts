import { byteLength, LOCAL_TOOL_LIMITS } from "./common.js";
import {
  daysSinceUnixEpoch,
  epochNanosecondsFromUtcFields,
  isValidGregorianDate,
  NANOSECONDS_PER_DAY,
  type TemporalDateTimeFields,
  utcFieldsFromEpochNanoseconds,
  zonedFieldsFromEpochNanoseconds,
} from "./temporalGregorian.js";
import { parseTemporalLog, type TemporalLogContext } from "./temporalLog.js";

export type TemporalCandidate =
  | {
      readonly family: "log_timestamp";
      readonly text: string;
      readonly context?: TemporalLogContext;
    }
  | { readonly family: "rfc3339_instant"; readonly text: string }
  | {
      readonly family: "labelled_unix_epoch";
      readonly text: string;
      readonly epochOrigin?: TemporalEpochOrigin;
    }
  | {
      readonly family: "explicit_unix_epoch";
      readonly text: string;
      readonly epochOrigin?: TemporalEpochOrigin;
    }
  | {
      readonly family: "inferred_epoch";
      readonly text: string;
      readonly epochOrigin: TemporalEpochOrigin;
    }
  | { readonly family: "calendar_date"; readonly text: string };

export type TemporalSourceFamily = TemporalCandidate["family"];
export type TemporalInstantSourceFamily = Exclude<TemporalSourceFamily, "calendar_date">;
export type TemporalEpochOrigin = "unix" | "hfs_plus" | "gregorian" | "webkit" | "filetime";
export type TemporalEpochUnit =
  | "seconds"
  | "milliseconds"
  | "microseconds"
  | "nanoseconds"
  | "hundred_nanoseconds";
export type TemporalFractionalDigits = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

interface ParsedTemporalBase {
  readonly text: string;
  readonly epochOrigin?: TemporalEpochOrigin;
}

export type ParsedTemporalInstant = ParsedTemporalBase & {
  readonly kind: "instant";
  readonly epochNanoseconds: bigint;
  readonly secondsPresent: boolean;
  readonly fractionalDigits: TemporalFractionalDigits;
} & (
    | { readonly family: "rfc3339_instant" }
    | {
        readonly family: "log_timestamp";
        readonly format: string;
        readonly assumptions: readonly string[];
      }
    | {
        readonly family: "labelled_unix_epoch" | "explicit_unix_epoch" | "inferred_epoch";
        readonly epochUnit: TemporalEpochUnit;
        readonly epochOrigin?: TemporalEpochOrigin;
      }
  );

/** Reserved for future calendar-date support; never returned or presented today. */
export interface ParsedTemporalCalendarDate extends ParsedTemporalBase {
  readonly kind: "calendar_date";
  readonly family: "calendar_date";
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export type ParsedTemporal = ParsedTemporalInstant | ParsedTemporalCalendarDate;

export type TemporalParseRefusal =
  | "missing_temporal_context"
  | "ambiguous_civil_time"
  | "input_too_large"
  | "source_family_disabled"
  | "invalid_syntax"
  | "invalid_calendar_date"
  | "invalid_clock_time"
  | "leap_second_unsupported"
  | "unknown_offset"
  | "invalid_numeric_offset"
  | "ambiguous_epoch_unit"
  | "noncanonical_epoch"
  | "precision_exceeds_nanoseconds"
  | "outside_supported_range"
  | "inexact_value";

export type TemporalParseResult =
  | { readonly status: "accepted"; readonly value: ParsedTemporal }
  | {
      readonly status: "refused";
      readonly family: TemporalSourceFamily;
      readonly reason: TemporalParseRefusal;
    };

export interface TemporalPresentationProfile {
  readonly zone: "browser_local" | "utc";
  readonly format: "readable" | "iso_8601";
}

export interface TemporalPresentationContext {
  readonly profile: TemporalPresentationProfile;
  readonly browserZone?: string;
  readonly referenceEpochNanoseconds: bigint;
}

export type TemporalSourceDisclosure =
  | {
      readonly family: "rfc3339_instant";
      readonly secondsPresent: boolean;
      readonly fractionalDigits: TemporalFractionalDigits;
    }
  | {
      readonly family: "log_timestamp";
      readonly secondsPresent: boolean;
      readonly fractionalDigits: TemporalFractionalDigits;
      readonly format: string;
      readonly assumptions: readonly string[];
    }
  | {
      readonly family: "labelled_unix_epoch" | "explicit_unix_epoch" | "inferred_epoch";
      readonly secondsPresent: boolean;
      readonly fractionalDigits: TemporalFractionalDigits;
      readonly epochUnit: TemporalEpochUnit;
      readonly epochOrigin?: TemporalEpochOrigin;
    };

export type TemporalEffectiveZone =
  | {
      readonly kind: "utc";
      readonly offsetSeconds: 0;
      readonly offsetText: "Z";
    }
  | {
      readonly kind: "browser_local";
      readonly ianaName: string;
      readonly offsetSeconds: number;
      readonly offsetText: string;
    };

export type TemporalRelativeUnit =
  | "now"
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "week"
  | "month"
  | "year";

export interface TemporalPresentationSuccess {
  readonly status: "presented";
  /** `calendar_date` is reserved and currently disabled. */
  readonly kind: "instant" | "calendar_date";
  readonly source: TemporalSourceDisclosure;
  readonly absolute: {
    readonly text: string;
    readonly changed: boolean;
    readonly effectiveZone: TemporalEffectiveZone;
  };
  readonly relative: {
    readonly text: string;
    readonly direction: "past" | "now" | "future";
    readonly unit: TemporalRelativeUnit;
    readonly magnitude: bigint;
    readonly nextChangeAtEpochNanoseconds: bigint;
  };
}

export type TemporalPresentationRefusal =
  | "invalid_profile"
  | "missing_browser_zone"
  | "invalid_browser_zone"
  | "invalid_reference_time"
  | "unsupported_temporal_kind"
  | "outside_formatter_range";

export type TemporalPresentationResult =
  | TemporalPresentationSuccess
  | {
      readonly status: "refused";
      readonly reason: TemporalPresentationRefusal;
    };

type TemporalAbsolutePresentationSuccess = Omit<TemporalPresentationSuccess, "relative">;
type TemporalAbsolutePresentationResult =
  | TemporalAbsolutePresentationSuccess
  | {
      readonly status: "refused";
      readonly reason: Exclude<TemporalPresentationRefusal, "invalid_reference_time">;
    };

const RFC_3339_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;
const CANONICAL_EPOCH = /^-?(?:0|[1-9]\d*)$/;
const INTEGER_SPELLING = /^-?\d+$/;
const NANOSECONDS_PER_SECOND = 1_000_000_000n;
const NANOSECONDS_PER_MINUTE = 60n * NANOSECONDS_PER_SECOND;
const NANOSECONDS_PER_HOUR = 60n * NANOSECONDS_PER_MINUTE;
const NANOSECONDS_PER_WEEK = 7n * NANOSECONDS_PER_DAY;
const NANOSECONDS_PER_MONTH = 30n * NANOSECONDS_PER_DAY;
const NANOSECONDS_PER_YEAR = 365n * NANOSECONDS_PER_DAY;
const MIN_FORMATTABLE_INSTANT = BigInt(daysSinceUnixEpoch(1, 1, 1)) * NANOSECONDS_PER_DAY;
const MAX_FORMATTABLE_INSTANT =
  BigInt(daysSinceUnixEpoch(9_999, 12, 31) + 1) * NANOSECONDS_PER_DAY - 1n;

export type TemporalInstantAdapterValue = readonly [
  epochNanoseconds: bigint,
  secondsPresent: boolean,
  fractionalDigits: TemporalFractionalDigits,
  epochUnit: TemporalEpochUnit | undefined,
];
type TemporalInstantCoreResult = TemporalInstantAdapterValue | TemporalParseRefusal;

function refused(family: TemporalSourceFamily, reason: TemporalParseRefusal): TemporalParseResult {
  return { status: "refused", family, reason };
}

function supportedInstant(epochNanoseconds: bigint): boolean {
  return epochNanoseconds >= MIN_FORMATTABLE_INSTANT && epochNanoseconds <= MAX_FORMATTABLE_INSTANT;
}

function parseRfc3339InstantCore(text: string): TemporalInstantCoreResult {
  const match = RFC_3339_INSTANT.exec(text);
  if (!match) return "invalid_syntax";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? "";
  const offset = match[8] ?? "";
  if (!isValidGregorianDate(year, month, day)) return "invalid_calendar_date";
  if (second === 60) return "leap_second_unsupported";
  if (hour > 23 || minute > 59 || second > 59) return "invalid_clock_time";
  if (fraction.length > 9) return "precision_exceeds_nanoseconds";
  if (offset === "-00:00") return "unknown_offset";
  const offsetHours = offset === "Z" ? 0 : Number(offset.slice(1, 3));
  const offsetMinutes = offset === "Z" ? 0 : Number(offset.slice(4, 6));
  if (offsetHours > 23 || offsetMinutes > 59) return "invalid_numeric_offset";
  const offsetSign = offset === "Z" || offset[0] === "+" ? 1 : -1;
  const signedOffsetNanoseconds =
    BigInt(offsetSign * (offsetHours * 60 + offsetMinutes)) * NANOSECONDS_PER_MINUTE;
  const epochNanoseconds =
    epochNanosecondsFromUtcFields({
      year,
      month,
      day,
      hour,
      minute,
      second,
      nanosecond: Number(fraction.padEnd(9, "0")),
    }) - signedOffsetNanoseconds;
  if (!supportedInstant(epochNanoseconds)) return "outside_supported_range";
  return [epochNanoseconds, true, fraction.length as TemporalFractionalDigits, undefined];
}

function epochUnitForDigits(digits: number): {
  readonly unit: TemporalEpochUnit;
  readonly multiplier: bigint;
  readonly fractionalDigits: TemporalFractionalDigits;
} | null {
  if (digits <= 10) return { unit: "seconds", multiplier: 1_000_000_000n, fractionalDigits: 0 };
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

function parseUnixEpochCore(
  candidate: Extract<
    TemporalCandidate,
    {
      family: "labelled_unix_epoch" | "explicit_unix_epoch";
    }
  >,
): TemporalInstantCoreResult {
  const parseText =
    candidate.family === "explicit_unix_epoch" ? candidate.text.trim() : candidate.text;
  const decimal = /^(-?)(0|[1-9]\d{0,9})\.(\d+)$/.exec(parseText);
  if (decimal) {
    const fraction = decimal[3] ?? "";
    if (fraction.length > 9) return "precision_exceeds_nanoseconds";
    if (candidate.family === "labelled_unix_epoch" && (decimal[2]?.length ?? 0) < 10)
      return "ambiguous_epoch_unit";
    if (decimal[1] && /^0+$/.test(`${decimal[2]}${fraction}`)) return "noncanonical_epoch";
    const epochNanoseconds =
      (BigInt(decimal[2] ?? "0") * NANOSECONDS_PER_SECOND + BigInt(fraction.padEnd(9, "0"))) *
      (decimal[1] ? -1n : 1n);
    if (!supportedInstant(epochNanoseconds)) return "outside_supported_range";
    return [epochNanoseconds, true, fraction.length as TemporalFractionalDigits, "seconds"];
  }
  if (!INTEGER_SPELLING.test(parseText)) return "invalid_syntax";
  const digits = parseText.startsWith("-") ? parseText.slice(1) : parseText;
  if ((candidate.family === "labelled_unix_epoch" && digits.length < 10) || digits.length > 19)
    return "ambiguous_epoch_unit";
  if (!CANONICAL_EPOCH.test(parseText) || parseText === "-0") return "noncanonical_epoch";
  const inference = epochUnitForDigits(digits.length);
  if (!inference) return "ambiguous_epoch_unit";
  const epochNanoseconds = BigInt(parseText) * inference.multiplier;
  if (!supportedInstant(epochNanoseconds)) return "outside_supported_range";
  return [epochNanoseconds, true, inference.fractionalDigits, inference.unit];
}

/** Package-private exact core shared by public parsing and legacy adapters. */
export function parseTemporalInstantForAdapter(
  candidate: TemporalCandidate,
): TemporalInstantCoreResult {
  if (byteLength(candidate.text) > LOCAL_TOOL_LIMITS.inputBytes) return "input_too_large";
  switch (candidate.family) {
    case "log_timestamp": {
      const parsed = parseTemporalLog(candidate.text, candidate.context);
      if (typeof parsed === "string") return parsed;
      if (!supportedInstant(parsed.epochNanoseconds)) return "outside_supported_range";
      return [parsed.epochNanoseconds, true, parsed.fractionalDigits, undefined];
    }
    case "rfc3339_instant":
      return parseRfc3339InstantCore(candidate.text);
    case "labelled_unix_epoch":
    case "explicit_unix_epoch":
      return parseUnixEpochCore(candidate);
    default:
      return "source_family_disabled";
  }
}

/** The sole admission authority for temporal candidates. */
export function parseTemporalCandidate(candidate: TemporalCandidate): TemporalParseResult {
  if (candidate.family === "log_timestamp") {
    if (byteLength(candidate.text) > LOCAL_TOOL_LIMITS.inputBytes)
      return refused(candidate.family, "input_too_large");
    const parsed = parseTemporalLog(candidate.text, candidate.context);
    if (typeof parsed === "string") return refused(candidate.family, parsed);
    if (!supportedInstant(parsed.epochNanoseconds))
      return refused(candidate.family, "outside_supported_range");
    return {
      status: "accepted",
      value: {
        kind: "instant",
        family: "log_timestamp",
        text: candidate.text,
        secondsPresent: true,
        ...parsed,
      },
    };
  }
  const core = parseTemporalInstantForAdapter(candidate);
  if (typeof core === "string") return refused(candidate.family, core);
  const [epochNanoseconds, secondsPresent, fractionalDigits, epochUnit] = core;
  switch (candidate.family) {
    case "rfc3339_instant":
      return {
        status: "accepted",
        value: {
          kind: "instant",
          family: candidate.family,
          text: candidate.text,
          epochNanoseconds,
          secondsPresent,
          fractionalDigits,
        },
      };
    case "labelled_unix_epoch":
    case "explicit_unix_epoch":
      return {
        status: "accepted",
        value: {
          kind: "instant",
          family: candidate.family,
          text: candidate.text,
          epochNanoseconds,
          secondsPresent,
          fractionalDigits,
          epochUnit: epochUnit as TemporalEpochUnit,
        },
      };
    default:
      return refused(candidate.family, "source_family_disabled");
  }
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function fractionText(
  fields: TemporalDateTimeFields,
  fractionalDigits: TemporalFractionalDigits,
): string {
  return fractionalDigits === 0 ? "" : `.${pad(fields.nanosecond, 9).slice(0, fractionalDigits)}`;
}

function isoOffset(offsetSeconds: number): string {
  const sign = offsetSeconds < 0 ? "-" : "+";
  const absolute = Math.abs(offsetSeconds);
  const hours = Math.floor(absolute / 3_600);
  const minutes = Math.floor((absolute % 3_600) / 60);
  const seconds = absolute % 60;
  return `${sign}${pad(hours)}:${pad(minutes)}${seconds === 0 ? "" : `:${pad(seconds)}`}`;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function formatAbsolute(
  fields: TemporalDateTimeFields,
  secondsPresent: boolean,
  fractionalDigits: TemporalFractionalDigits,
  format: TemporalPresentationProfile["format"],
  zoneSuffix: string,
): string {
  const seconds = secondsPresent
    ? `:${pad(fields.second)}${fractionText(fields, fractionalDigits)}`
    : "";
  if (format === "iso_8601")
    return `${pad(fields.year, 4)}-${pad(fields.month)}-${pad(fields.day)}T${pad(fields.hour)}:${pad(fields.minute)}${seconds}${zoneSuffix}`;
  const hour = fields.hour % 12 || 12;
  const dayPeriod = fields.hour < 12 ? "AM" : "PM";
  return `${MONTH_NAMES[fields.month - 1]} ${fields.day}, ${pad(fields.year, 4)}, ${hour}:${pad(fields.minute)}${seconds} ${dayPeriod} ${zoneSuffix}`;
}

function sourceDisclosure(value: ParsedTemporalInstant): TemporalSourceDisclosure {
  const precision = {
    secondsPresent: value.secondsPresent,
    fractionalDigits: value.fractionalDigits,
  } as const;
  if (value.family === "log_timestamp")
    return {
      family: value.family,
      format: value.format,
      assumptions: value.assumptions,
      ...precision,
    };
  return value.family === "rfc3339_instant"
    ? { family: value.family, ...precision }
    : {
        family: value.family,
        epochUnit: value.epochUnit,
        ...precision,
      };
}

function selectedRelativeUnit(elapsed: bigint): {
  readonly unit: Exclude<TemporalRelativeUnit, "now">;
  readonly duration: bigint;
  readonly upperBoundary?: bigint;
} {
  if (elapsed < NANOSECONDS_PER_MINUTE)
    return {
      unit: "second",
      duration: NANOSECONDS_PER_SECOND,
      upperBoundary: NANOSECONDS_PER_MINUTE,
    };
  if (elapsed < NANOSECONDS_PER_HOUR)
    return {
      unit: "minute",
      duration: NANOSECONDS_PER_MINUTE,
      upperBoundary: NANOSECONDS_PER_HOUR,
    };
  if (elapsed < NANOSECONDS_PER_DAY)
    return {
      unit: "hour",
      duration: NANOSECONDS_PER_HOUR,
      upperBoundary: NANOSECONDS_PER_DAY,
    };
  if (elapsed < NANOSECONDS_PER_WEEK)
    return {
      unit: "day",
      duration: NANOSECONDS_PER_DAY,
      upperBoundary: NANOSECONDS_PER_WEEK,
    };
  if (elapsed < NANOSECONDS_PER_MONTH)
    return {
      unit: "week",
      duration: NANOSECONDS_PER_WEEK,
      upperBoundary: NANOSECONDS_PER_MONTH,
    };
  if (elapsed < NANOSECONDS_PER_YEAR)
    return {
      unit: "month",
      duration: NANOSECONDS_PER_MONTH,
      upperBoundary: NANOSECONDS_PER_YEAR,
    };
  return { unit: "year", duration: NANOSECONDS_PER_YEAR };
}

function presentRelative(
  target: bigint,
  reference: bigint,
): TemporalPresentationSuccess["relative"] {
  const difference = target - reference;
  const elapsed = difference < 0n ? -difference : difference;
  if (elapsed < NANOSECONDS_PER_SECOND)
    return {
      text: "now",
      direction: "now",
      unit: "now",
      magnitude: 0n,
      nextChangeAtEpochNanoseconds: target + NANOSECONDS_PER_SECOND,
    };
  const selected = selectedRelativeUnit(elapsed);
  const magnitude = elapsed / selected.duration;
  const singular = magnitude === 1n ? selected.unit : `${selected.unit}s`;
  if (difference > 0n) {
    return {
      text: `in ${magnitude} ${singular}`,
      direction: "future",
      unit: selected.unit,
      magnitude,
      nextChangeAtEpochNanoseconds: target - magnitude * selected.duration + 1n,
    };
  }
  const nextMagnitudeBoundary = (magnitude + 1n) * selected.duration;
  const nextElapsed =
    selected.upperBoundary !== undefined && selected.upperBoundary < nextMagnitudeBoundary
      ? selected.upperBoundary
      : nextMagnitudeBoundary;
  return {
    text: `${magnitude} ${singular} ago`,
    direction: "past",
    unit: selected.unit,
    magnitude,
    nextChangeAtEpochNanoseconds: target + nextElapsed,
  };
}

function validProfile(profile: TemporalPresentationProfile): boolean {
  return (
    (profile.zone === "browser_local" || profile.zone === "utc") &&
    (profile.format === "readable" || profile.format === "iso_8601")
  );
}

type TemporalAbsoluteCore = readonly [
  text: string,
  offsetSeconds: number,
  offsetText: string,
  canonicalZone: string | undefined,
];
type TemporalAbsoluteCoreResult =
  | TemporalAbsoluteCore
  | Exclude<TemporalPresentationRefusal, "invalid_reference_time">;

/** Package-private formatter core shared by public presentation and adapters. */
export function presentTemporalInstantForAdapter(
  value: TemporalInstantAdapterValue,
  profile: TemporalPresentationProfile,
  browserZone?: string,
): TemporalAbsoluteCoreResult {
  if (!profile || !validProfile(profile)) return "invalid_profile";
  if (!supportedInstant(value[0])) return "outside_formatter_range";

  let fields: TemporalDateTimeFields;
  let offsetSeconds: number;
  let offsetText: string;
  let canonicalZone: string | undefined;
  let isoZoneSuffix: string;
  let readableZoneSuffix: string;
  if (profile.zone === "utc") {
    fields = utcFieldsFromEpochNanoseconds(value[0]);
    offsetSeconds = 0;
    offsetText = "Z";
    isoZoneSuffix = "Z";
    readableZoneSuffix = "UTC";
  } else {
    if (browserZone === undefined) return "missing_browser_zone";
    const zoned = zonedFieldsFromEpochNanoseconds(value[0], browserZone);
    if (!zoned) return "invalid_browser_zone";
    fields = zoned;
    offsetSeconds = zoned.offsetSeconds;
    offsetText = isoOffset(offsetSeconds);
    canonicalZone = zoned.canonicalZone;
    isoZoneSuffix = offsetText;
    readableZoneSuffix = `UTC${offsetText.replace("-", "−")}`;
  }
  if (fields.year < 1 || fields.year > 9_999) return "outside_formatter_range";
  return [
    formatAbsolute(
      fields,
      value[1],
      value[2],
      profile.format,
      profile.format === "iso_8601" ? isoZoneSuffix : readableZoneSuffix,
    ),
    offsetSeconds,
    offsetText,
    canonicalZone,
  ];
}

/** Package-private absolute adapter used by the explicit and compatibility tools. */
function presentTemporalAbsolute(
  value: ParsedTemporal,
  profile: TemporalPresentationProfile,
  browserZone?: string,
): TemporalAbsolutePresentationResult {
  if (!profile || !validProfile(profile)) return { status: "refused", reason: "invalid_profile" };
  if (value.kind !== "instant") return { status: "refused", reason: "unsupported_temporal_kind" };
  if (!supportedInstant(value.epochNanoseconds))
    return { status: "refused", reason: "outside_formatter_range" };
  const core = presentTemporalInstantForAdapter(
    [
      value.epochNanoseconds,
      value.secondsPresent,
      value.fractionalDigits,
      value.family === "rfc3339_instant" || value.family === "log_timestamp"
        ? undefined
        : value.epochUnit,
    ],
    profile,
    browserZone,
  );
  if (typeof core === "string") return { status: "refused", reason: core };
  const [absoluteText, offsetSeconds, offsetText, canonicalZone] = core;
  const effectiveZone: TemporalEffectiveZone =
    profile.zone === "utc"
      ? { kind: "utc", offsetSeconds: 0, offsetText: "Z" }
      : {
          kind: "browser_local",
          ianaName: canonicalZone as string,
          offsetSeconds,
          offsetText,
        };
  return {
    status: "presented",
    kind: "instant",
    source: sourceDisclosure(value),
    absolute: {
      text: absoluteText,
      changed: absoluteText !== value.text,
      effectiveZone,
    },
  };
}

/** The sole profile formatter and relative-time policy authority. */
export function presentTemporal(
  value: ParsedTemporal,
  context: TemporalPresentationContext,
): TemporalPresentationResult {
  if (!context.profile || !validProfile(context.profile))
    return { status: "refused", reason: "invalid_profile" };
  if (
    typeof context.referenceEpochNanoseconds !== "bigint" ||
    !supportedInstant(context.referenceEpochNanoseconds)
  )
    return { status: "refused", reason: "invalid_reference_time" };
  const absolute = presentTemporalAbsolute(value, context.profile, context.browserZone);
  if (absolute.status === "refused") return absolute;
  if (value.kind !== "instant") return { status: "refused", reason: "unsupported_temporal_kind" };
  return {
    ...absolute,
    relative: presentRelative(value.epochNanoseconds, context.referenceEpochNanoseconds),
  };
}

/** Exact decimal rendering used only by the explicit RFC-to-Unix adapter. */
export function formatEpochNanosecondsInUnit(
  epochNanoseconds: bigint,
  unit: "seconds" | "milliseconds",
): string {
  const divisor = unit === "seconds" ? NANOSECONDS_PER_SECOND : 1_000_000n;
  const sign = epochNanoseconds < 0n ? "-" : "";
  const absolute = epochNanoseconds < 0n ? -epochNanoseconds : epochNanoseconds;
  const whole = absolute / divisor;
  const remainder = absolute % divisor;
  if (remainder === 0n) return `${sign}${whole}`;
  return `${sign}${whole}.${remainder
    .toString()
    .padStart(String(divisor).length - 1, "0")
    .replace(/0+$/, "")}`;
}
