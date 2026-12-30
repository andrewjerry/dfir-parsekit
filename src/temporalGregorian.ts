const NANOSECONDS_PER_SECOND = 1_000_000_000n;
const SECONDS_PER_DAY = 86_400n;

export const NANOSECONDS_PER_DAY = SECONDS_PER_DAY * NANOSECONDS_PER_SECOND;

export interface TemporalDateTimeFields {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly nanosecond: number;
}

export interface ZonedTemporalDateTimeFields extends TemporalDateTimeFields {
  readonly canonicalZone: string;
  readonly offsetSeconds: number;
}

function floorDivide(dividend: bigint, divisor: bigint): bigint {
  const quotient = dividend / divisor;
  const remainder = dividend % divisor;
  return remainder < 0n ? quotient - 1n : quotient;
}

function isGregorianLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInGregorianMonth(year: number, month: number): number {
  if (month === 2) return isGregorianLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isValidGregorianDate(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= 1 &&
    year <= 9_999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInGregorianMonth(year, month)
  );
}

/** Whole proleptic-Gregorian days since 1970-01-01. */
export function daysSinceUnixEpoch(year: number, month: number, day: number): number {
  const adjustedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const adjustedMonth = month + (month > 2 ? -3 : 9);
  const dayOfYear = Math.floor((153 * adjustedMonth + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

export function epochNanosecondsFromUtcFields(fields: TemporalDateTimeFields): bigint {
  const day = BigInt(daysSinceUnixEpoch(fields.year, fields.month, fields.day));
  const secondOfDay = BigInt(fields.hour * 3_600 + fields.minute * 60 + fields.second);
  return (day * SECONDS_PER_DAY + secondOfDay) * NANOSECONDS_PER_SECOND + BigInt(fields.nanosecond);
}

export function utcFieldsFromEpochNanoseconds(epochNanoseconds: bigint): TemporalDateTimeFields {
  const epochSecond = floorDivide(epochNanoseconds, NANOSECONDS_PER_SECOND);
  const date = new Date(Number(epochSecond * 1_000n));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    nanosecond: Number(epochNanoseconds - epochSecond * NANOSECONDS_PER_SECOND),
  };
}

const IANA_ZONE_NAME = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/;

function numericPart(
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number | null {
  const value = parts.find((part) => part.type === type)?.value;
  if (value === undefined || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function offsetPart(parts: readonly Intl.DateTimeFormatPart[]): number | null {
  const value = parts.find((part) => part.type === "timeZoneName")?.value;
  const match = /^(?:GMT|UTC)(?:([+-])(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value ?? "");
  if (!match) return null;
  if (!match[1]) return 0;
  const seconds = Number(match[2]) * 3_600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return match[1] === "-" ? -seconds : seconds;
}

/**
 * Resolves target-instant fields and the exact tzdb offset exposed by Intl.
 * The caller supplies the zone; this helper never discovers ambient state.
 */
export function zonedFieldsFromEpochNanoseconds(
  epochNanoseconds: bigint,
  zone: string,
): ZonedTemporalDateTimeFields | null {
  if (!IANA_ZONE_NAME.test(zone)) return null;
  try {
    const formatter = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    });
    const epochSecond = floorDivide(epochNanoseconds, NANOSECONDS_PER_SECOND);
    const date = new Date(Number(epochSecond * 1_000n));
    if (Number.isNaN(date.valueOf())) return null;
    const parts = formatter.formatToParts(date);
    const year = numericPart(parts, "year");
    const month = numericPart(parts, "month");
    const day = numericPart(parts, "day");
    const hour = numericPart(parts, "hour");
    const minute = numericPart(parts, "minute");
    const second = numericPart(parts, "second");
    const offsetSeconds = offsetPart(parts);
    if (
      year === null ||
      month === null ||
      day === null ||
      hour === null ||
      minute === null ||
      second === null ||
      offsetSeconds === null ||
      !isValidGregorianDate(year, month, day) ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    )
      return null;
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      nanosecond: Number(epochNanoseconds - epochSecond * NANOSECONDS_PER_SECOND),
      canonicalZone: formatter.resolvedOptions().timeZone,
      offsetSeconds,
    };
  } catch {
    return null;
  }
}
