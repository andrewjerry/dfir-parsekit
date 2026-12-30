import { describe, expect, it } from "vitest";

import { parseTemporalCandidate, presentTemporal } from "../src/temporal.js";
import { discoverTemporalLogSpans } from "../src/temporalLog.js";

const context = {
  sourceZone: "UTC",
  referenceEpochNanoseconds: 1791201600000000000n,
};
function parse(text: string, sourceZone = "UTC") {
  const result = parseTemporalCandidate({
    family: "log_timestamp",
    text,
    context: { ...context, sourceZone },
  });
  if (result.status !== "accepted" || result.value.kind !== "instant")
    throw new Error(JSON.stringify(result));
  return result.value;
}

describe("exact log timestamp admission", () => {
  it.each([
    ["2023-08-20'T'13:20:10*633+0000", "2023-08-20T13:20:10.633Z"],
    ["2024 Mar 03 05:12:41.211 PDT", "2024-03-03T12:12:41.211Z"],
    ["Jan 21 18:20:11 +0000 2024", "2024-01-21T18:20:11Z"],
    ["19/Apr/2023:06:36:15 -0700", "2023-04-19T13:36:15Z"],
    ["Dec 2, 2023 2:39:58 AM", "2023-12-02T02:39:58Z"],
    ["23-02-11 16:47:35,985 +0000", "2023-02-11T16:47:35.985Z"],
    ["06/01/23 04:11:05", "2006-01-23T04:11:05Z"],
    ["220423 11:42:35", "2022-04-23T11:42:35Z"],
    ["20230423 11:42:35.173", "2023-04-23T11:42:35.173Z"],
    ["08/10/23*13:33:56", "2023-08-10T13:33:56Z"],
    ["23/Apr 11:42:35,173", "2026-04-23T11:42:35.173Z"],
    ["0423_11:42:35.883", "2026-04-23T11:42:35.883Z"],
    ["8/5/2023 3:31:18 AM:234", "2023-08-05T03:31:18.234Z"],
    ["9/28/2023 2:23:15 PM", "2023-09-28T14:23:15Z"],
    ["1/1/2024 12:00:00 AM", "2024-01-01T00:00:00Z"],
    ["1/1/2024 12:00:00 PM", "2024-01-01T12:00:00Z"],
    ["2024-01-01 00:00:00.000000001+0000", "2024-01-01T00:00:00.000000001Z"],
  ])("normalizes %s exactly to %s", (text, expected) => {
    const result = presentTemporal(parse(text), {
      profile: { zone: "utc", format: "iso_8601" },
      referenceEpochNanoseconds: context.referenceEpochNanoseconds,
    });
    expect(result.status).toBe("presented");
    if (result.status === "presented") expect(result.absolute.text).toBe(expected);
  });

  it("resolves a source zone independently of the chosen display zone", () => {
    expect(parse("2024-07-01 12:00:00", "America/New_York").epochNanoseconds).toBe(
      1719849600000000000n,
    );
    expect(parse("2024-01-01 12:00:00", "Asia/Kolkata").epochNanoseconds).toBe(
      1704090600000000000n,
    );
  });

  it("requires supplied context and discloses inferred year and source zone", () => {
    expect(
      parseTemporalCandidate({ family: "log_timestamp", text: "23/Apr 11:42:35,173" }),
    ).toMatchObject({
      status: "refused",
      reason: "missing_temporal_context",
    });
    expect(parse("23/Apr 11:42:35,173")).toMatchObject({
      family: "log_timestamp",
      assumptions: ["current year", "source timezone UTC"],
    });
  });

  it.each([
    "0:0:1",
    "1:2:3",
    "00:1:2",
    "00:01:2",
    "2012 10:20:30",
    "12_10:20:30",
    "202411 10:20:30.123",
  ])("refuses non-canonical single-digit clock or unseparated date widths in %s", (text) => {
    expect(parseTemporalCandidate({ family: "log_timestamp", text, context })).toMatchObject({
      status: "refused",
      reason: "invalid_syntax",
    });
  });

  it.each([
    "100:0:0:1::/64",
    "2001:db8:12:34:56::1",
    "fe80::12:34:56",
    "12:34:56::/64",
    "00:1a:2b:12:34:56",
    "12:34:56:ab:cd:ef",
    "DE:AD:BE:EF:12:34:56",
    "12:34:56/64",
    "/12:34:56",
    "12:34:56.txt",
    "2024.04.23 11:42:35",
    "20240423_11:42:35",
    "April 23, 2024 11:42:35",
    "23 April 2024 11:42:35",
    "2024-04-23_11:42:35",
    "2024/04/23  11:42:35",
  ])("does not discover a false-positive clock span in %s", (text) => {
    const accepted = discoverTemporalLogSpans(text).filter(
      (span) =>
        parseTemporalCandidate({
          family: "log_timestamp",
          text: text.slice(span.start, span.end),
          context,
        }).status === "accepted",
    );
    expect(accepted).toEqual([]);
  });

  it("refuses trailing AM/PM or malformed fractional tails without partial conversion", () => {
    for (const text of [
      "02:39:58 PM",
      "2024-01-01 02:39:58 PM",
      "2024-01-01 00:00:00.123garbage",
      "11:42:35.123garbage",
    ]) {
      const accepted = discoverTemporalLogSpans(text).filter(
        (span) =>
          parseTemporalCandidate({
            family: "log_timestamp",
            text: text.slice(span.start, span.end),
            context,
          }).status === "accepted",
      );
      expect(accepted).toEqual([]);
    }
    expect(discoverTemporalLogSpans("11:42:35: ERROR started")).toEqual([]);
    for (const bareClock of ["11:42:35", "11:42:35.173", "11:42:35,173"]) {
      expect(
        parseTemporalCandidate({ family: "log_timestamp", text: bareClock, context }),
      ).toMatchObject({
        status: "refused",
        reason: "invalid_syntax",
      });
      expect(discoverTemporalLogSpans(`event ${bareClock} complete`)).toEqual([]);
    }
    expect(
      discoverTemporalLogSpans("2024-01-01 00:00:00,GET,/api").map((span) =>
        "2024-01-01 00:00:00,GET,/api".slice(span.start, span.end),
      ),
    ).toEqual(["2024-01-01 00:00:00"]);
  });

  it.each(["1700000000.000000001", "1439277406.903768018", "-1.000000001"])(
    "preserves decimal Unix nanoseconds in %s",
    (text) => {
      const result = parseTemporalCandidate({
        family: "explicit_unix_epoch",
        text,
      });
      expect(result.status).toBe("accepted");
      if (result.status === "accepted" && result.value.kind === "instant") {
        const negative = text.startsWith("-");
        const [whole, fraction] = text.replace("-", "").split(".");
        expect(result.value.epochNanoseconds).toBe(
          (BigInt(whole ?? "0") * 1_000_000_000n + BigInt((fraction ?? "").padEnd(9, "0"))) *
            (negative ? -1n : 1n),
        );
        expect(result.value.fractionalDigits).toBe(fraction?.length);
      }
    },
  );

  it("suppresses bare HH:mm:ss in duration/subtitle/OUI contexts and MMdd_HH:mm:ss after underscore", () => {
    expect(
      discoverTemporalLogSpans(
        "Duration: 00:05:12.400 00:01:23,456 --> 00:01:25,000 OUI 00:50:56 prefix_0102_03:04:05",
      ),
    ).toEqual([]);
  });
});
