import { createToolResult, type ToolResult, validateInput } from "./common.js";
import {
  formatEpochNanosecondsInUnit,
  parseTemporalInstantForAdapter,
  presentTemporalInstantForAdapter,
  type TemporalCandidate,
  type TemporalInstantAdapterValue,
  type TemporalParseRefusal,
  type TemporalPresentationProfile,
} from "./temporal.js";

const PARSE_ERRORS: Readonly<Record<TemporalParseRefusal, string>> = {
  input_too_large: "Input exceeds the 64 KiB local-tool limit.",
  source_family_disabled: "That temporal source family is not enabled.",
  invalid_syntax:
    "Use a canonical Unix integer or RFC 3339 YYYY-MM-DDTHH:mm:ss[.fraction](Z|±HH:MM).",
  missing_temporal_context: "Timestamp needs a source timezone and reference date.",
  ambiguous_civil_time: "Timestamp falls in a timezone gap or repeated hour.",
  invalid_calendar_date: "Timestamp calendar date is invalid.",
  invalid_clock_time: "Timestamp time is invalid.",
  leap_second_unsupported: "Leap seconds are not supported.",
  unknown_offset: "-00:00 is an unknown local offset, not a Unix instant.",
  invalid_numeric_offset: "Timezone offset must be between -23:59 and +23:59.",
  ambiguous_epoch_unit: "Unix timestamp must contain 1–19 digits with an unambiguous magnitude.",
  noncanonical_epoch: "Unix timestamp must not use leading zeroes or negative zero.",
  precision_exceeds_nanoseconds: "Timestamp precision beyond nanoseconds is not supported.",
  outside_supported_range: "Timestamp is outside the supported formatting range.",
  inexact_value: "Timestamp cannot be represented exactly.",
};

function parseInstant(candidate: TemporalCandidate): TemporalInstantAdapterValue | ToolResult {
  const result = parseTemporalInstantForAdapter(candidate);
  return typeof result !== "string" ? result : { ok: false, error: PARSE_ERRORS[result] };
}

function isInstant(
  value: TemporalInstantAdapterValue | ToolResult,
): value is TemporalInstantAdapterValue {
  return Array.isArray(value);
}

function presentInstant(
  value: TemporalInstantAdapterValue,
  profile: TemporalPresentationProfile,
  browserZone?: string,
): ToolResult {
  const result = presentTemporalInstantForAdapter(value, profile, browserZone);
  return typeof result !== "string"
    ? createToolResult(
        result[0],
        profile.zone === "utc"
          ? "Presented exactly in UTC."
          : `Presented exactly in ${result[3] ?? "the selected timezone"}.`,
      )
    : {
        ok: false,
        error:
          result === "invalid_browser_zone" || result === "missing_browser_zone"
            ? "Use a supported IANA timezone, such as America/Chicago."
            : "Timestamp cannot be presented with that profile.",
      };
}

export function unixToIso(value: string): ToolResult {
  const parsed = parseInstant({ family: "explicit_unix_epoch", text: value });
  if (!isInstant(parsed)) return parsed;
  return presentInstant(parsed, { zone: "utc", format: "iso_8601" });
}

export function isoToUnix(value: string, unit: "seconds" | "milliseconds" = "seconds"): ToolResult {
  const parsed = parseInstant({ family: "rfc3339_instant", text: value });
  if (!isInstant(parsed)) return parsed;
  return createToolResult(
    formatEpochNanosecondsInUnit(parsed[0], unit),
    `Converted exactly to Unix ${unit}.`,
  );
}

function formatInZone(date: Date, zone: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    }).format(date);
  } catch {
    return null;
  }
}

function civilParts(value: string): {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");
  if (
    ![year, month, day, hour, minute, second].every(Number.isInteger) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null;
  return { year, month, day, hour, minute, second };
}

function zonedCivilToInstant(value: string, zone: string): Date | null {
  const civil = civilParts(value);
  if (!civil) return null;
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    });
    const intendedUtc = Date.UTC(
      civil.year,
      civil.month - 1,
      civil.day,
      civil.hour,
      civil.minute,
      civil.second,
    );
    const offsetFor = (date: Date): number | null => {
      const offset = formatter
        .formatToParts(date)
        .find((part) => part.type === "timeZoneName")?.value;
      const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(offset ?? "");
      return match
        ? (match[1] === "+" ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3]))
        : null;
    };
    const firstOffset = offsetFor(new Date(intendedUtc));
    if (firstOffset === null) return null;
    const offsets = new Set([firstOffset, firstOffset - 60, firstOffset + 60]);
    const candidates = [...offsets]
      .map((offset) => new Date(intendedUtc - offset * 60_000))
      .filter((candidate) => {
        const values = Object.fromEntries(
          formatter
            .formatToParts(candidate)
            .filter((part) =>
              ["year", "month", "day", "hour", "minute", "second"].includes(part.type),
            )
            .map((part) => [part.type, Number(part.value)]),
        );
        return (
          values.year === civil.year &&
          values.month === civil.month &&
          values.day === civil.day &&
          values.hour === civil.hour &&
          values.minute === civil.minute &&
          values.second === civil.second
        );
      });
    return candidates.sort((left, right) => left.valueOf() - right.valueOf())[0] ?? null;
  } catch {
    return null;
  }
}

/** Converts an exact instant, or explicit civil text plus Source -> Target. */
export function convertTimezone(value: string, zone: string): ToolResult {
  const invalid = validateInput(value);
  if (invalid) return invalid;
  const [sourceZone, targetZone, ...extra] = zone.split(/\s*->\s*/);
  if (extra.length > 0)
    return {
      ok: false,
      error: "Use one target timezone or `Source/Zone -> Target/Zone`.",
    };
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim());
  if (hasOffset) {
    if (!sourceZone) return { ok: false, error: "Use a supported target IANA timezone." };
    const parsed = parseInstant({ family: "rfc3339_instant", text: value });
    if (!isInstant(parsed)) return parsed;
    return presentInstant(
      parsed,
      { zone: "browser_local", format: "iso_8601" },
      targetZone ?? sourceZone,
    );
  }
  if (!targetZone)
    return {
      ok: false,
      error: "A civil timestamp requires `Source/Zone -> Target/Zone`.",
    };
  const date = zonedCivilToInstant(value, sourceZone ?? "");
  if (!date || Number.isNaN(date.valueOf()))
    return {
      ok: false,
      error: "Use a valid civil timestamp and IANA source timezone.",
    };
  const rendered = formatInZone(date, targetZone);
  return rendered === null
    ? {
        ok: false,
        error: "Use supported IANA timezones, such as America/Chicago.",
      }
    : createToolResult(rendered, `Converted locally to ${targetZone}.`);
}
