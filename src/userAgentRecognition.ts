import {
  parseUserAgent,
  USER_AGENT_PARSER_LIMITS,
  type UserAgentParseResult,
  userAgentNamedValue,
  userAgentProductStart,
  userAgentSpecialProduct,
} from "./userAgent.js";

export interface UserAgentCandidate {
  readonly kind: "user_agent";
  readonly start: number;
  readonly end: number;
  readonly original: string;
  readonly parsed: UserAgentParseResult;
}

// Discover product/comment sequences wherever they appear in text. The scanner
// supplies bounded chunks; unmatched prose/markup remains outside the range.
const PRODUCT = /^(?!HTTP\/[0-9])[A-Za-z][A-Za-z0-9._-]*\/[vV]?[0-9][A-Za-z0-9._+-]*(?:,\d+)*/u;
const EXPLICIT_UA_FIELD =
  /^\s*["']?(?:user[_ -]?agent|http_user_agent|useragent)["']?\s*[:=]\s*(["']?)\s*/iu;
const EXPLICIT_PRODUCT_START = /^[A-Za-z][A-Za-z0-9._-]*\/[0-9][A-Za-z0-9._-]*/u;
const UNLABELLED_STANDALONE_PRODUCT =
  /^\s*["']?([A-Za-z][A-Za-z0-9_-]+\/[0-9]+\.[0-9][A-Za-z0-9._-]*)/u;
const EXPLICIT_FIELD_PLACEHOLDERS =
  /^(?:-|null|undefined|none|n\/a|true|false|unknown|\*|string(?:\s*\|\s*(?:null|undefined))?;?)$/iu;

function closingQuoteIndex(line: string, start: number, quote: string): number {
  for (let index = start; index < line.length; index += 1) {
    if (line[index] === "\\") {
      index += 1;
      continue;
    }
    if (line[index] === quote) return index;
  }
  return -1;
}

export function detectUserAgentCandidates(text: string): readonly UserAgentCandidate[] {
  return recognizeUserAgentCandidates(text).candidates;
}

/** Pure discovery diagnostics. No clock, transport, telemetry or identity dependencies. */
export function recognizeUserAgentCandidates(text: string): {
  readonly candidates: readonly UserAgentCandidate[];
  readonly diagnostics: {
    readonly attempts: number;
    readonly unknown: number;
    readonly malformed: number;
    readonly inputLimited: number;
  };
} {
  const diagnostics = {
    attempts: 0,
    unknown: 0,
    malformed: 0,
    inputLimited: 0,
  };
  const parse = (value: string): UserAgentParseResult => {
    diagnostics.attempts++;
    const result = parseUserAgent(value);
    if (result.outcome === "unknown") {
      if (result.reason === "oversized") diagnostics.inputLimited++;
      else if (result.reason === "malformed" || result.reason === "empty") diagnostics.malformed++;
      else diagnostics.unknown++;
    }
    return result;
  };
  const candidates: UserAgentCandidate[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    // Non-product defaults are admitted only as complete standalone values or
    // explicit fields. The parser remains authoritative for their identity.
    const named = userAgentNamedValue.exec(line);
    if (named?.[1]) {
      const original = named[1];
      const start = line.length - (named[2]?.length ?? 0) - original.length;
      const parsed = parse(original);
      if (parsed.outcome !== "unknown")
        candidates.push({
          kind: "user_agent",
          start: offset + start,
          end: offset + start + original.length,
          original,
          parsed,
        });
      offset += line.length + 1;
      continue;
    }
    const starts = [...line.matchAll(userAgentProductStart)].map((match) => match.index);
    let explicitFieldStart = -1;
    let requireFullLine = false;
    // An explicit field admits unsupported clients; unlabelled standalone products require a known parser match.
    if (!starts.length) {
      const field = EXPLICIT_UA_FIELD.exec(line);
      if (field) {
        const fieldStart = field[0].length;
        const openingQuote = field[1] ?? "";
        if (EXPLICIT_PRODUCT_START.test(line.slice(fieldStart))) {
          starts.push(fieldStart);
          explicitFieldStart = fieldStart;
        } else {
          const quoteEnd = openingQuote ? closingQuoteIndex(line, fieldStart, openingQuote) : -1;
          const end = quoteEnd >= 0 ? quoteEnd : line.replace(/["']?,?\s*$/u, "").length;
          const original = line.slice(fieldStart, end);
          if (original.length > USER_AGENT_PARSER_LIMITS.inputBytes) {
            diagnostics.attempts++;
            diagnostics.inputLimited++;
          }
          const isPlaceholderOrCode =
            EXPLICIT_FIELD_PLACEHOLDERS.test(original.trim()) ||
            (!openingQuote && /[;{}]|\b=>\b|\(\s*["']/u.test(original));
          if (
            original &&
            !isPlaceholderOrCode &&
            original.length <= USER_AGENT_PARSER_LIMITS.inputBytes &&
            ![...original].some((character) => {
              const code = character.codePointAt(0) ?? 0;
              return code < 32 || (code >= 127 && code <= 159);
            })
          ) {
            const parsed = parse(original);
            const isProseSentence =
              parsed.outcome === "unknown" &&
              !original.includes("/") &&
              original.trim().split(/\s+/u).length >= 3;
            if (
              !isProseSentence &&
              !(parsed.outcome === "unknown" && parsed.reason === "oversized")
            )
              candidates.push({
                kind: "user_agent",
                start: offset + fieldStart,
                end: offset + end,
                original,
                parsed,
              });
          }
        }
      } else {
        const standalone = UNLABELLED_STANDALONE_PRODUCT.exec(line);
        if (standalone?.[1]) {
          starts.push(standalone[0].length - standalone[1].length);
          requireFullLine = true;
        }
      }
    }
    let consumed = 0;
    for (const start of starts) {
      if (start < consumed) continue;
      let cursor = start;
      let end = start;
      while (cursor < line.length && cursor - start < USER_AGENT_PARSER_LIMITS.inputBytes) {
        const product = PRODUCT.exec(line.slice(cursor));
        if (product) {
          if (line[cursor + product[0].length] === "/") {
            if (cursor === start) end = start;
            break;
          }
          cursor += product[0].length;
          end = cursor;
        } else if (/^Brave(?=\s*(?:$|["'],?\s*$))/u.test(line.slice(cursor))) {
          cursor += 5;
          end = cursor;
        } else if (
          /^Mobile(?=\s*(?:$|["'],?\s*$)|\s+(?:[A-Za-z][A-Za-z0-9._-]*\/[vV]?[0-9]|\(|\[))/u.test(
            line.slice(cursor),
          )
        ) {
          cursor += 6;
          end = cursor;
        } else if (
          /^(?:OverDrive Media Console|MsnBot-Media )\/[A-Za-z0-9._-]+/u.test(line.slice(cursor))
        ) {
          const named = /^(?:OverDrive Media Console|MsnBot-Media )\/[A-Za-z0-9._-]+/u.exec(
            line.slice(cursor),
          );
          cursor += named?.[0].length ?? 0;
          end = cursor;
        } else if (/^;\s*\+https?:\/\/[^\s"'<>]+/u.test(line.slice(cursor))) {
          const contact = /^;\s*\+https?:\/\/[^\s"'<>]+/u.exec(line.slice(cursor));
          cursor += contact?.[0].length ?? 0;
          end = cursor;
        } else if (/^(?:Ubuntu (?=Chromium\/)|like (?=Chrome\/))/u.test(line.slice(cursor))) {
          const compatibility = /^(?:Ubuntu (?=Chromium\/)|like (?=Chrome\/))/u.exec(
            line.slice(cursor),
          );
          cursor += compatibility?.[0].length ?? 0;
        } else if (
          /^(?:SE 2\.X MetaSr [0-9.]+|TheWorld [0-9.]+|Opera [0-9.]+)/u.test(line.slice(cursor))
        ) {
          const legacy = /^(?:SE 2\.X MetaSr [0-9.]+|TheWorld [0-9.]+|Opera [0-9.]+)/u.exec(
            line.slice(cursor),
          );
          cursor += legacy?.[0].length ?? 0;
          end = cursor;
        } else if (/^like Gecko\b/u.test(line.slice(cursor))) {
          cursor += 10;
          end = cursor;
        } else if (/^;\s*compatible;\s*/u.test(line.slice(cursor))) {
          const compatible = /^;\s*compatible;\s*/u.exec(line.slice(cursor));
          cursor += compatible?.[0].length ?? 0;
        } else if (line[cursor] === "(" || line[cursor] === "[" || line[cursor] === ";") {
          if (line[cursor] === ";") {
            cursor++;
            while (line[cursor] === " ") cursor++;
            if (line[cursor] !== "(") break;
          }
          let depth = 0;
          const opening = line[cursor];
          const closing = opening === "[" ? "]" : ")";
          const commentStart = cursor;
          do {
            if (line[cursor] === opening) depth++;
            if (line[cursor] === closing) depth--;
            cursor++;
          } while (
            cursor < line.length &&
            cursor - start <= USER_AGENT_PARSER_LIMITS.inputBytes &&
            depth > 0 &&
            depth <= 8
          );
          if (depth !== 0) {
            cursor = commentStart;
            break;
          }
          end = cursor;
        } else if (cursor === start && userAgentSpecialProduct.test(line.slice(cursor))) {
          const match = userAgentSpecialProduct.exec(line.slice(cursor));
          if (!match) break;
          cursor += match[0].length;
          end = cursor;
        } else break;
        while (line[cursor] === " " || line[cursor] === "\t") cursor++;
      }
      if (end === start) continue;
      if (line[end] === "/") continue;
      // Standalone values may carry opaque trailing vendor data (or legacy
      // `/version` suffixes). Never absorb neighboring observables or prose.
      if (
        start === 0 &&
        cursor > end &&
        /^(?:[A-Za-z]{24,}|\/[0-9.]+)$/u.test(line.slice(cursor)) &&
        line.length <= USER_AGENT_PARSER_LIMITS.inputBytes
      )
        end = line.length;
      if (requireFullLine && !/^\s*["']?,?\s*$/u.test(line.slice(end))) continue;
      const original = line.slice(start, end);
      const parsed = parse(original);
      if (requireFullLine && parsed.outcome === "unknown") continue;
      if (
        parsed.outcome === "unknown" &&
        (parsed.reason === "oversized" ||
          parsed.reason === "empty" ||
          parsed.reason === "malformed")
      )
        continue;
      if (
        start > 0 &&
        explicitFieldStart !== start &&
        parsed.outcome === "unknown" &&
        /^Mozilla\/[45]\.0$/u.test(original)
      )
        continue;
      candidates.push({
        kind: "user_agent",
        start: offset + start,
        end: offset + end,
        original,
        parsed,
      });
      consumed = end;
    }
    offset += line.length + 1;
  }
  return { candidates, diagnostics };
}
