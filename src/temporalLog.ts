import type { TemporalFractionalDigits, TemporalParseRefusal } from "./temporal.js";
import {
  epochNanosecondsFromUtcFields,
  isValidGregorianDate,
  type TemporalDateTimeFields,
  zonedFieldsFromEpochNanoseconds,
} from "./temporalGregorian.js";
import { TEMPORAL_LOG_FORMATS } from "./temporalLogFormats.js";

export interface TemporalLogContext {
  /** Supplied by the caller; this module never reads a clock or browser zone. */
  readonly referenceEpochNanoseconds: bigint;
  readonly sourceZone: string;
}

export interface TemporalLogValue {
  readonly epochNanoseconds: bigint;
  readonly fractionalDigits: TemporalFractionalDigits;
  readonly format: string;
  readonly assumptions: readonly string[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// Explicit abbreviation offsets, rather than host-dependent Date.parse.
const ZONES: Readonly<Record<string, string>> = {
  UTC: "+00:00",
  GMT: "+00:00",
  PST: "-08:00",
  PDT: "-07:00",
  MST: "-07:00",
  MDT: "-06:00",
  CST: "-06:00",
  CDT: "-05:00",
  EST: "-05:00",
  EDT: "-04:00",
};
const TOKENS = /yyyy|yy|MMM|MM|dd|HH|hh|mm|ss|SSS|ZZZZ|zzz|a|'T'|'Z'/g;
const NUMERIC_TOKENS = new Set(["yyyy", "yy", "MM", "dd", "HH", "hh", "mm", "ss"]);
const TOKEN_PATTERNS: Readonly<Record<string, string>> = {
  yyyy: "\\d{4}",
  yy: "\\d{2}",
  MMM: "[A-Za-z]{3}",
  MM: "\\d{1,2}",
  dd: "\\d{1,2}",
  HH: "\\d{2}",
  hh: "\\d{1,2}",
  mm: "\\d{2}",
  ss: "\\d{2}",
  SSS: "\\d+",
  ZZZZ: "(?:'(?:[+-]\\d{2}:?\\d{2}|Z)'|[+-]\\d{2}:?\\d{2}|Z)",
  zzz: "[A-Za-z]{3}",
  a: "[AaPp][Mm]",
  "'T'": "(?:'T'|T)",
  "'Z'": "(?:'(?:Z|[+-]\\d{2}:?\\d{2})'|Z|[+-]\\d{2}:?\\d{2})",
};

function escapeLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ \\t]+");
}

function compile(format: string): {
  readonly format: string;
  readonly tokens: readonly string[];
  readonly source: string;
} {
  const matches = [...format.matchAll(TOKENS)];
  const tokens: string[] = [];
  let source = "";
  let end = 0;
  for (const [index, match] of matches.entries()) {
    const token = match[0];
    const start = match.index;
    const tokenEnd = start + token.length;
    source += escapeLiteral(format.slice(end, start));
    tokens.push(token);
    const prev = matches[index - 1];
    const next = matches[index + 1];
    const adjacentToNumeric =
      (prev !== undefined &&
        prev.index + prev[0].length === start &&
        NUMERIC_TOKENS.has(prev[0])) ||
      (next !== undefined && next.index === tokenEnd && NUMERIC_TOKENS.has(next[0]));
    // Unseparated date digits (e.g. yyMMdd, yyyyMMdd, MMdd) require fixed two-digit widths.
    const pattern =
      (token === "MM" || token === "dd") && adjacentToNumeric ? "\\d{2}" : TOKEN_PATTERNS[token];
    // All captures are token values; offset alternation must be noncapturing.
    source += `(${pattern})`;
    end = tokenEnd;
  }
  source += escapeLiteral(format.slice(end));
  return { format, tokens, source };
}

// Plain SQL timestamps share the same fields as the listed suffixed forms.
const PATTERNS = [...new Set([...TEMPORAL_LOG_FORMATS, "yyyy-MM-dd HH:mm:ss"])].map((format) => {
  const pattern = compile(format);
  const leadingBoundary = format.startsWith("MMdd_") ? "(?<![0-9A-Za-z_])" : "(?<![0-9A-Za-z])";
  return {
    ...pattern,
    exact: new RegExp(`^${pattern.source}$`),
    locator: new RegExp(`${leadingBoundary}${pattern.source}(?![0-9A-Za-z])`, "g"),
  };
});

/** Candidate discovery also reports refused spans, so callers can suppress
 * shorter dates, clocks, or epoch fragments within a complete timestamp. */
export function discoverTemporalLogSpans(
  text: string,
): readonly { start: number; end: number; format: string }[] {
  const spans: { start: number; end: number; format: string }[] = [];
  for (const pattern of PATTERNS) {
    for (const match of text.matchAll(pattern.locator)) {
      let end = match.index + match[0].length;
      // Reserve unsupported extensions too: never turn a prefix of a longer
      // timestamp into an accepted shorter clock/date.
      const tailPattern = pattern.tokens.includes("a")
        ? /^(?:[.,:*]\d+[A-Za-z]*)?(?:[ \t]*'?([+-]\d{2}:?\d{2}|Z|[A-Z]{3})'?(?![0-9A-Za-z]))?/
        : /^(?:[.,:*]\d+[A-Za-z]*)?(?:[ \t]*'?([+-]\d{2}:?\d{2}|Z|[A-Z]{3})'?(?![0-9A-Za-z])|[ \t]+[AaPp][Mm](?![0-9A-Za-z]))?/;
      const tail = tailPattern.exec(text.slice(end))?.[0] ?? "";
      end += tail.length;
      // Reject colon-delimited IPv6/MAC/fingerprint tails, path/CIDR suffixes, and dotted identifiers.
      const trailing = text.slice(end);
      if (/^(?::[0-9A-Za-z:]|\/[0-9A-Za-z]|\.[A-Za-z])/.test(trailing)) continue;
      spans.push({ start: match.index, end, format: pattern.format });
    }
  }
  // Maximal span wins, including when parsing that maximal span will refuse.
  return spans
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .filter((span, index, all) => !all.slice(0, index).some((prior) => prior.end > span.start));
}

function resolveCivil(fields: TemporalDateTimeFields, zone: string): bigint | null {
  const wall = epochNanosecondsFromUtcFields(fields);
  if (zone === "UTC" || zone === "Etc/UTC") return wall;
  const offsets = new Set<number>();
  // Sample both sides of transitions, including half-hour and date-line jumps.
  for (const hours of [-48, -24, 0, 24, 48]) {
    const zoned = zonedFieldsFromEpochNanoseconds(wall + BigInt(hours) * 3_600_000_000_000n, zone);
    if (!zoned) return null;
    offsets.add(zoned.offsetSeconds);
  }
  const matches: bigint[] = [];
  for (const offset of offsets) {
    const instant = wall - BigInt(offset) * 1_000_000_000n;
    const zoned = zonedFieldsFromEpochNanoseconds(instant, zone);
    if (
      zoned &&
      ["year", "month", "day", "hour", "minute", "second", "nanosecond"].every(
        (key) =>
          zoned[key as keyof TemporalDateTimeFields] ===
          fields[key as keyof TemporalDateTimeFields],
      )
    )
      matches.push(instant);
  }
  // Gaps and folds cannot identify one instant without an explicit offset.
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export function parseTemporalLog(
  text: string,
  context?: TemporalLogContext,
): TemporalLogValue | TemporalParseRefusal {
  for (const pattern of PATTERNS) {
    const match = pattern.exact.exec(text);
    if (!match) continue;
    const values = Object.fromEntries(
      pattern.tokens.map((token, index) => [token, match[index + 1] ?? ""]),
    );
    const assumptions: string[] = [];
    const reference =
      context &&
      !values.yyyy &&
      !values.yy &&
      zonedFieldsFromEpochNanoseconds(context.referenceEpochNanoseconds, context.sourceZone);
    const year = values.yyyy
      ? Number(values.yyyy)
      : values.yy
        ? 2000 + Number(values.yy)
        : (reference || undefined)?.year;
    if (values.yy) assumptions.push("two-digit year interpreted as 2000–2099");
    if (!values.yyyy && !values.yy) assumptions.push("current year");
    const month = values.MMM
      ? MONTHS.indexOf(values.MMM.toLowerCase()) + 1
      : values.MM
        ? Number(values.MM)
        : (reference || undefined)?.month;
    const day = values.dd ? Number(values.dd) : (reference || undefined)?.day;
    if (year === undefined || month === undefined || day === undefined)
      return "missing_temporal_context";
    if (!isValidGregorianDate(year, month, day)) return "invalid_calendar_date";
    let hour = Number(values.HH ?? values.hh);
    const minute = Number(values.mm);
    const second = Number(values.ss);
    if (values.hh) {
      if (hour < 1 || hour > 12) return "invalid_clock_time";
      hour = (hour % 12) + (values.a?.toUpperCase() === "PM" ? 12 : 0);
    }
    if (second === 60) return "leap_second_unsupported";
    if (hour > 23 || minute > 59 || second > 59) return "invalid_clock_time";
    const fraction = values.SSS ?? "";
    if (fraction.length > 9) return "precision_exceeds_nanoseconds";
    const fields = {
      year,
      month,
      day,
      hour,
      minute,
      second,
      nanosecond: Number(fraction.padEnd(9, "0")),
    };
    const rawZone = values.ZZZZ ?? values["'Z'"] ?? (values.zzz && ZONES[values.zzz.toUpperCase()]);
    if (values.zzz && !rawZone) return "unknown_offset";
    let epochNanoseconds: bigint;
    if (rawZone) {
      const zone = rawZone.replace(/'/g, "");
      if (/^-00:?00$/.test(zone)) return "unknown_offset";
      const offset = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
      if (zone !== "Z" && !offset) return "invalid_numeric_offset";
      if (offset && (Number(offset[2]) > 23 || Number(offset[3]) > 59))
        return "invalid_numeric_offset";
      const seconds = offset
        ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 3600 + Number(offset[3]) * 60)
        : 0;
      epochNanoseconds = epochNanosecondsFromUtcFields(fields) - BigInt(seconds) * 1_000_000_000n;
    } else {
      if (!context) return "missing_temporal_context";
      assumptions.push(`source timezone ${context.sourceZone}`);
      const instant = resolveCivil(fields, context.sourceZone);
      if (instant === null) return "ambiguous_civil_time";
      epochNanoseconds = instant;
    }
    return {
      epochNanoseconds,
      fractionalDigits: fraction.length as TemporalFractionalDigits,
      format: pattern.format,
      assumptions,
    };
  }
  return "invalid_syntax";
}
