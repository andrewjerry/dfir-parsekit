import { describe, expect, it } from "vitest";

import {
  type ParsedTemporalInstant,
  parseAmbientTemporalCandidate,
  parseTemporalCandidate,
  presentTemporal,
  type TemporalCandidate,
  type TemporalPresentationContext,
  type TemporalPresentationResult,
} from "../src/index.js";

const SECOND = 1_000_000_000n;
const MINUTE = 60n * SECOND;
const HOUR = 60n * MINUTE;
const DAY = 24n * HOUR;

function acceptedInstant(candidate: TemporalCandidate): ParsedTemporalInstant {
  const result = parseTemporalCandidate(candidate);
  if (result.status !== "accepted" || result.value.kind !== "instant")
    throw new Error(`Expected acceptance, received ${JSON.stringify(result)}`);
  return result.value;
}

function presented(
  value: ParsedTemporalInstant,
  context: TemporalPresentationContext,
): Extract<TemporalPresentationResult, { status: "presented" }> {
  const result = presentTemporal(value, context);
  if (result.status !== "presented")
    throw new Error(`Expected presentation, received ${JSON.stringify(result)}`);
  return result;
}

function instantAt(epochNanoseconds: bigint): ParsedTemporalInstant {
  return {
    kind: "instant",
    family: "explicit_unix_epoch",
    epochUnit: "nanoseconds",
    text: epochNanoseconds.toString(),
    epochNanoseconds,
    secondsPresent: true,
    fractionalDigits: 9,
  };
}

const UTC_ISO_CONTEXT = {
  profile: { zone: "utc", format: "iso_8601" },
  referenceEpochNanoseconds: 0n,
} as const;

describe("TEMPORAL-PARSE", () => {
  it("admits exact RFC 3339 instants through nanoseconds", () => {
    const fixtures = [
      ["2024-01-01T00:00:00Z", 0],
      ["2024-01-01T00:00:00.1Z", 1],
      ["2024-01-01T00:00:00.12Z", 2],
      ["2024-01-01T00:00:00.123Z", 3],
      ["2024-01-01T00:00:00.1234Z", 4],
      ["2024-01-01T00:00:00.12345Z", 5],
      ["2024-01-01T00:00:00.123456Z", 6],
      ["2024-01-01T00:00:00.1234567Z", 7],
      ["2024-01-01T00:00:00.12345678Z", 8],
      ["2024-01-01T00:00:00.123456789Z", 9],
    ] as const;
    for (const [text, digits] of fixtures) {
      const value = acceptedInstant({ family: "rfc3339_instant", text });
      expect(value).toMatchObject({
        family: "rfc3339_instant",
        text,
        secondsPresent: true,
        fractionalDigits: digits,
      });
      expect(value.epochNanoseconds).toBe(
        1_704_067_200n * SECOND +
          (digits === 0
            ? 0n
            : BigInt(text.match(/\.(\d+)/)?.[1] ?? "0") * 10n ** BigInt(9 - digits)),
      );
    }
  });

  it("applies numeric offsets without host parsing or loss", () => {
    const base = acceptedInstant({
      family: "rfc3339_instant",
      text: "2024-01-01T00:00:00.123456789Z",
    });
    for (const text of [
      "2024-01-01T05:30:00.123456789+05:30",
      "2023-12-31T18:30:00.123456789-05:30",
      "2024-01-01T23:59:00.123456789+23:59",
    ]) {
      expect(acceptedInstant({ family: "rfc3339_instant", text }).epochNanoseconds).toBe(
        base.epochNanoseconds,
      );
    }
    expect(
      acceptedInstant({
        family: "rfc3339_instant",
        text: "1969-12-31T23:59:59.999999999Z",
      }).epochNanoseconds,
    ).toBe(-1n);
  });

  it("selects every canonical epoch unit at its digit boundaries", () => {
    const fixtures = [
      ["1", "seconds", 0],
      ["9999999999", "seconds", 0],
      ["10000000000", "milliseconds", 3],
      ["9999999999999", "milliseconds", 3],
      ["10000000000000", "microseconds", 6],
      ["9999999999999999", "microseconds", 6],
      ["10000000000000000", "nanoseconds", 9],
      ["1000000000000000000", "nanoseconds", 9],
    ] as const;
    for (const [text, epochUnit, fractionalDigits] of fixtures) {
      const value = acceptedInstant({
        family: "explicit_unix_epoch",
        text,
      });
      expect(value).toMatchObject({ epochUnit, fractionalDigits });
    }
    expect(
      acceptedInstant({
        family: "labelled_unix_epoch",
        text: "1704067200",
      }),
    ).toMatchObject({
      epochUnit: "seconds",
      epochNanoseconds: 1_704_067_200n * SECOND,
    });
    expect(
      acceptedInstant({
        family: "labelled_unix_epoch",
        text: "-1704067200",
      }),
    ).toMatchObject({
      epochUnit: "seconds",
      epochNanoseconds: -1_704_067_200n * SECOND,
    });
    expect(acceptedInstant({ family: "explicit_unix_epoch", text: "0" })).toMatchObject({
      epochUnit: "seconds",
      epochNanoseconds: 0n,
      fractionalDigits: 0,
    });
  });

  it("infers unlabelled epoch families only when exactly one origin lands in 2000–2040", () => {
    const fixtures = [
      ["946684800", "unix", "seconds", 946_684_800n * SECOND],
      ["946684800000", "unix", "milliseconds", 946_684_800n * SECOND],
      ["946684800000000", "unix", "microseconds", 946_684_800n * SECOND],
      ["946684800000000000", "unix", "nanoseconds", 946_684_800n * SECOND],
      ["3029529600", "hfs_plus", "seconds", 946_684_800n * SECOND],
      ["63082281600", "gregorian", "seconds", 946_684_800n * SECOND],
    ] as const;
    for (const [text, epochOrigin, epochUnit, epochNanoseconds] of fixtures) {
      expect(
        parseAmbientTemporalCandidate({
          family: "inferred_epoch",
          text,
          epochOrigin,
        }),
      ).toMatchObject({
        status: "accepted",
        value: {
          family: "inferred_epoch",
          epochOrigin,
          epochUnit,
          epochNanoseconds,
        },
      });
    }
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "125911584000000000",
        epochOrigin: "filetime",
      }),
    ).toMatchObject({
      status: "accepted",
      value: {
        epochOrigin: "filetime",
        epochUnit: "hundred_nanoseconds",
        epochNanoseconds: 946_684_800n * SECOND,
      },
    });
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "125911584000000000",
        epochOrigin: "webkit",
      }),
    ).toMatchObject({
      status: "accepted",
      value: { epochOrigin: "webkit", epochNanoseconds: 946_684_800n * SECOND },
    });
  });

  it("keeps labelled historical epoch spellings explicit and refuses out-of-window inference", () => {
    for (const [text, epochOrigin] of [
      ["3029529600", "hfs_plus"],
      ["63082281600", "gregorian"],
      ["125911584000000000", "webkit"],
      ["125911584000000000", "filetime"],
    ] as const) {
      expect(
        parseAmbientTemporalCandidate({
          family: "labelled_unix_epoch",
          text,
          epochOrigin,
        }),
      ).toMatchObject({ status: "accepted", value: { epochOrigin } });
    }
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "1704067200",
        epochOrigin: "hfs_plus",
      }),
    ).toMatchObject({ status: "refused", reason: "outside_supported_range" });
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "1893456000",
        epochOrigin: "unix",
      }),
    ).toMatchObject({ status: "accepted" });
    expect(
      parseAmbientTemporalCandidate({
        family: "inferred_epoch",
        text: "946684799",
        epochOrigin: "unix",
      }),
    ).toMatchObject({ status: "refused", reason: "outside_supported_range" });
  });

  it("refuses every closed invalid or disabled family without echoed text", () => {
    const fixtures = [
      [{ family: "calendar_date", text: "2024-01-01" }, "source_family_disabled"],
      [{ family: "rfc3339_instant", text: "2024-01-01 00:00:00Z" }, "invalid_syntax"],
      [{ family: "rfc3339_instant", text: "2023-02-29T00:00:00Z" }, "invalid_calendar_date"],
      [{ family: "rfc3339_instant", text: "2024-01-01T24:00:00Z" }, "invalid_clock_time"],
      [{ family: "rfc3339_instant", text: "2024-01-01T00:00:60Z" }, "leap_second_unsupported"],
      [{ family: "rfc3339_instant", text: "2024-01-01T00:00:00-00:00" }, "unknown_offset"],
      [{ family: "rfc3339_instant", text: "2024-01-01T00:00:00+24:00" }, "invalid_numeric_offset"],
      [
        { family: "rfc3339_instant", text: "2024-01-01T00:00:00.1234567890Z" },
        "precision_exceeds_nanoseconds",
      ],
      [{ family: "rfc3339_instant", text: "0000-01-01T00:00:00Z" }, "invalid_calendar_date"],
      [{ family: "labelled_unix_epoch", text: "123456789" }, "ambiguous_epoch_unit"],
      [{ family: "explicit_unix_epoch", text: "0000000001" }, "noncanonical_epoch"],
      [{ family: "explicit_unix_epoch", text: "-0" }, "noncanonical_epoch"],
      [{ family: "explicit_unix_epoch", text: "+1704067200" }, "invalid_syntax"],
      [{ family: "explicit_unix_epoch", text: "10000000000000000000" }, "ambiguous_epoch_unit"],
    ] as const satisfies readonly [TemporalCandidate, string][];
    for (const [candidate, reason] of fixtures) {
      const result = parseTemporalCandidate(candidate);
      expect(result).toEqual({
        status: "refused",
        family: candidate.family,
        reason,
      });
      expect(Object.keys(result).sort()).toEqual(["family", "reason", "status"]);
    }
  });

  it("keeps civil date-times, time-only text, whitespace, and large input out", () => {
    for (const text of [
      "2024-01-01T00:00:00",
      "00:00:00",
      " 2024-01-01T00:00:00Z",
      "2024-01-01T00:00:00Z ",
      "2024-01-01T00:00Z",
      "2024-01-01t00:00:00z",
    ]) {
      expect(parseTemporalCandidate({ family: "rfc3339_instant", text })).toMatchObject({
        status: "refused",
        reason: "invalid_syntax",
      });
    }
    expect(
      parseTemporalCandidate({
        family: "rfc3339_instant",
        text: "x".repeat(64 * 1024 + 1),
      }),
    ).toEqual({
      status: "refused",
      family: "rfc3339_instant",
      reason: "input_too_large",
    });
  });

  it("enforces the exact year 0001–9999 formatting range", () => {
    for (const text of ["0001-01-01T00:00:00Z", "9999-12-31T23:59:59.999999999Z"]) {
      const value = acceptedInstant({ family: "rfc3339_instant", text });
      expect(presented(value, UTC_ISO_CONTEXT).absolute.text).toBe(text);
    }
    expect(
      parseTemporalCandidate({
        family: "rfc3339_instant",
        text: "0001-01-01T00:00:00+00:01",
      }),
    ).toMatchObject({
      status: "refused",
      reason: "outside_supported_range",
    });
    expect(
      parseTemporalCandidate({
        family: "rfc3339_instant",
        text: "9999-12-31T23:59:59.999999999-00:01",
      }),
    ).toMatchObject({
      status: "refused",
      reason: "outside_supported_range",
    });
  });

  it("round-trips bounded exact nanosecond properties deterministically", () => {
    let state = 0x5eed1234;
    for (let index = 0; index < 256; index += 1) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      const epochNanoseconds =
        1_600_000_000_000_000_000n + BigInt(state) * 123_456_789n + BigInt(index);
      const source = acceptedInstant({
        family: "explicit_unix_epoch",
        text: epochNanoseconds.toString(),
      });
      const normalized = presented(source, UTC_ISO_CONTEXT).absolute.text;
      const reparsed = acceptedInstant({
        family: "rfc3339_instant",
        text: normalized,
      });
      expect(reparsed.epochNanoseconds).toBe(epochNanoseconds);
    }
  });

  it("refuses bounded hostile strings without throwing", () => {
    let state = 0xc0ffee;
    const alphabet = "0123456789-T:+.Zz /\\\u202e\u0000abcdef";
    for (let index = 0; index < 512; index += 1) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      const length = state % 96;
      let text = "";
      for (let offset = 0; offset < length; offset += 1) {
        state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
        text += alphabet[state % alphabet.length];
      }
      expect(() => parseTemporalCandidate({ family: "rfc3339_instant", text })).not.toThrow();
    }
  });
});

describe("TEMPORAL-PRESENT", () => {
  const source = acceptedInstant({
    family: "rfc3339_instant",
    text: "2026-08-02T22:04:05.123Z",
  });

  it("renders all four deterministic profiles and exact-match success", () => {
    const fixtures = [
      ["browser_local", "readable", "August 2, 2026, 3:04:05.123 PM UTC−07:00"],
      ["utc", "readable", "August 2, 2026, 10:04:05.123 PM UTC"],
      ["browser_local", "iso_8601", "2026-08-02T15:04:05.123-07:00"],
      ["utc", "iso_8601", "2026-08-02T22:04:05.123Z"],
    ] as const;
    for (const [zone, format, expected] of fixtures) {
      const result = presented(source, {
        profile: { zone, format },
        ...(zone === "browser_local" ? { browserZone: "America/Los_Angeles" } : {}),
        referenceEpochNanoseconds: source.epochNanoseconds + 5n * MINUTE,
      });
      expect(result.absolute.text).toBe(expected);
      expect(result.absolute.changed).toBe(expected !== source.text);
      expect(result.relative).toMatchObject({
        text: "5 minutes ago",
        direction: "past",
        unit: "minute",
        magnitude: 5n,
      });
    }
  });

  it("uses the target-instant offset, including DST and non-hour zones", () => {
    const winter = acceptedInstant({
      family: "rfc3339_instant",
      text: "2024-03-10T07:30:00Z",
    });
    const summer = acceptedInstant({
      family: "rfc3339_instant",
      text: "2024-03-10T08:30:00Z",
    });
    expect(
      presented(winter, {
        profile: { zone: "browser_local", format: "iso_8601" },
        browserZone: "America/Chicago",
        referenceEpochNanoseconds: 0n,
      }).absolute,
    ).toMatchObject({
      text: "2024-03-10T01:30:00-06:00",
      effectiveZone: { offsetSeconds: -21_600, offsetText: "-06:00" },
    });
    expect(
      presented(summer, {
        profile: { zone: "browser_local", format: "iso_8601" },
        browserZone: "America/Chicago",
        referenceEpochNanoseconds: 0n,
      }).absolute,
    ).toMatchObject({
      text: "2024-03-10T03:30:00-05:00",
      effectiveZone: { offsetSeconds: -18_000, offsetText: "-05:00" },
    });
    expect(
      presented(source, {
        profile: { zone: "browser_local", format: "iso_8601" },
        browserZone: "Asia/Kathmandu",
        referenceEpochNanoseconds: 0n,
      }).absolute.text,
    ).toBe("2026-08-03T03:49:05.123+05:45");
  });

  it("preserves source unit precision without inventing or discarding digits", () => {
    const fixtures = [
      ["1704067200", "2024-01-01T00:00:00Z"],
      ["1704067200123", "2024-01-01T00:00:00.123Z"],
      ["1704067200123456", "2024-01-01T00:00:00.123456Z"],
      ["1704067200123456789", "2024-01-01T00:00:00.123456789Z"],
    ] as const;
    for (const [text, expected] of fixtures) {
      const value = acceptedInstant({ family: "explicit_unix_epoch", text });
      expect(presented(value, UTC_ISO_CONTEXT).absolute.text).toBe(expected);
    }
    expect(
      presented(
        acceptedInstant({
          family: "explicit_unix_epoch",
          text: "-1000000000000000001",
        }),
        UTC_ISO_CONTEXT,
      ).absolute.text,
    ).toBe("1938-04-24T22:13:19.999999999Z");

    const minutePrecision: ParsedTemporalInstant = {
      kind: "instant",
      family: "rfc3339_instant",
      text: "2024-01-01T00:00Z",
      epochNanoseconds: 1_704_067_200n * SECOND,
      secondsPresent: false,
      fractionalDigits: 0,
    };
    expect(presented(minutePrecision, UTC_ISO_CONTEXT).absolute).toEqual({
      text: "2024-01-01T00:00Z",
      changed: false,
      effectiveZone: { kind: "utc", offsetSeconds: 0, offsetText: "Z" },
    });
    expect(
      presented(minutePrecision, {
        profile: { zone: "utc", format: "readable" },
        referenceEpochNanoseconds: 0n,
      }).absolute.text,
    ).toBe("January 1, 2024, 12:00 AM UTC");
  });

  it("refuses invalid profiles, missing zones, and unsupported calendar values", () => {
    expect(
      presentTemporal(source, {
        profile: { zone: "browser_local", format: "readable" },
        referenceEpochNanoseconds: 0n,
      }),
    ).toEqual({ status: "refused", reason: "missing_browser_zone" });
    expect(
      presentTemporal(source, {
        profile: { zone: "browser_local", format: "readable" },
        browserZone: "PST",
        referenceEpochNanoseconds: 0n,
      }),
    ).toEqual({ status: "refused", reason: "invalid_browser_zone" });
    expect(
      presentTemporal(source, {
        profile: { zone: "utc", format: "locale" } as never,
        referenceEpochNanoseconds: 0n,
      }),
    ).toEqual({ status: "refused", reason: "invalid_profile" });
    expect(
      presentTemporal(source, {
        profile: { zone: "utc", format: "iso_8601" },
        referenceEpochNanoseconds: 0 as never,
      }),
    ).toEqual({ status: "refused", reason: "invalid_reference_time" });
    expect(
      presentTemporal(source, {
        profile: { zone: "utc", format: "iso_8601" },
        referenceEpochNanoseconds: 10n ** 100n,
      }),
    ).toEqual({ status: "refused", reason: "invalid_reference_time" });
    expect(
      presentTemporal(
        {
          kind: "calendar_date",
          family: "calendar_date",
          text: "2024-01-01",
          year: 2024,
          month: 1,
          day: 1,
        },
        UTC_ISO_CONTEXT,
      ),
    ).toEqual({ status: "refused", reason: "unsupported_temporal_kind" });
  });

  it("uses exact symmetric relative thresholds and deterministic wording", () => {
    const cases = [
      [SECOND - 1n, "now", "now", 0n],
      [SECOND, "1 second", "second", 1n],
      [SECOND + 1n, "1 second", "second", 1n],
      [60n * SECOND - 1n, "59 seconds", "second", 59n],
      [60n * SECOND, "1 minute", "minute", 1n],
      [60n * SECOND + 1n, "1 minute", "minute", 1n],
      [60n * MINUTE - 1n, "59 minutes", "minute", 59n],
      [60n * MINUTE, "1 hour", "hour", 1n],
      [60n * MINUTE + 1n, "1 hour", "hour", 1n],
      [24n * HOUR - 1n, "23 hours", "hour", 23n],
      [24n * HOUR, "1 day", "day", 1n],
      [24n * HOUR + 1n, "1 day", "day", 1n],
      [7n * DAY - 1n, "6 days", "day", 6n],
      [7n * DAY, "1 week", "week", 1n],
      [7n * DAY + 1n, "1 week", "week", 1n],
      [30n * DAY - 1n, "4 weeks", "week", 4n],
      [30n * DAY, "1 month", "month", 1n],
      [30n * DAY + 1n, "1 month", "month", 1n],
      [365n * DAY - 1n, "12 months", "month", 12n],
      [365n * DAY, "1 year", "year", 1n],
      [365n * DAY + 1n, "1 year", "year", 1n],
    ] as const;
    for (const [elapsed, phrase, unit, magnitude] of cases) {
      const future = presented(instantAt(elapsed), UTC_ISO_CONTEXT).relative;
      const past = presented(instantAt(-elapsed), UTC_ISO_CONTEXT).relative;
      if (phrase === "now") {
        expect(future).toMatchObject({
          text: "now",
          direction: "now",
          unit,
          magnitude,
        });
        expect(past).toMatchObject({
          text: "now",
          direction: "now",
          unit,
          magnitude,
        });
      } else {
        expect(future).toMatchObject({
          text: `in ${phrase}`,
          direction: "future",
          unit,
          magnitude,
        });
        expect(past).toMatchObject({
          text: `${phrase} ago`,
          direction: "past",
          unit,
          magnitude,
        });
      }
      expect(future.text).not.toContain("-0");
      expect(past.text).not.toContain("-0");
    }
  });

  it("returns the exact next nanosecond boundary in both directions", () => {
    const past = presented(instantAt(-(59n * SECOND + 500_000_000n)), UTC_ISO_CONTEXT).relative;
    expect(past).toMatchObject({ text: "59 seconds ago" });
    expect(past.nextChangeAtEpochNanoseconds).toBe(500_000_000n);

    const future = presented(instantAt(59n * SECOND + 500_000_000n), UTC_ISO_CONTEXT).relative;
    expect(future).toMatchObject({ text: "in 59 seconds" });
    expect(future.nextChangeAtEpochNanoseconds).toBe(500_000_001n);

    const exactFutureMinute = presented(instantAt(60n * SECOND), UTC_ISO_CONTEXT).relative;
    expect(exactFutureMinute).toMatchObject({ text: "in 1 minute" });
    expect(exactFutureMinute.nextChangeAtEpochNanoseconds).toBe(1n);

    const futureNow = presented(instantAt(500_000_000n), UTC_ISO_CONTEXT).relative;
    expect(futureNow.nextChangeAtEpochNanoseconds).toBe(1_500_000_000n);

    for (const target of [
      500_000_000n,
      59n * SECOND + 500_000_000n,
      60n * SECOND,
      29n * DAY,
      30n * DAY,
      364n * DAY,
      365n * DAY,
      -(59n * SECOND + 500_000_000n),
      -29n * DAY,
      -364n * DAY,
    ]) {
      const value = instantAt(target);
      const initial = presented(value, UTC_ISO_CONTEXT).relative;
      const before = presented(value, {
        ...UTC_ISO_CONTEXT,
        referenceEpochNanoseconds: initial.nextChangeAtEpochNanoseconds - 1n,
      }).relative;
      const at = presented(value, {
        ...UTC_ISO_CONTEXT,
        referenceEpochNanoseconds: initial.nextChangeAtEpochNanoseconds,
      }).relative;
      expect(before.text).toBe(initial.text);
      expect(at.text).not.toBe(initial.text);
    }
  });

  it("keeps elapsed relative phrases independent of UTC, zones, and DST", () => {
    const target = acceptedInstant({
      family: "rfc3339_instant",
      text: "2024-03-10T08:30:00.000000001Z",
    });
    const reference = target.epochNanoseconds + 23n * HOUR;
    const utc = presented(target, {
      profile: { zone: "utc", format: "readable" },
      referenceEpochNanoseconds: reference,
    }).relative;
    const local = presented(target, {
      profile: { zone: "browser_local", format: "readable" },
      browserZone: "America/Chicago",
      referenceEpochNanoseconds: reference,
    }).relative;
    expect(local).toEqual(utc);
    expect(local.text).toBe("23 hours ago");

    const afterLongDay = target.epochNanoseconds + 25n * HOUR;
    expect(
      presented(target, {
        profile: { zone: "browser_local", format: "readable" },
        browserZone: "America/Chicago",
        referenceEpochNanoseconds: afterLongDay,
      }).relative.text,
    ).toBe("1 day ago");
  });
});
