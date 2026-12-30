import { decodeBase64 } from "./encoding.js";

// Authored English letter-pair coverage, not a trained language model or a
// probability. Include ordinary prose and common analyst vocabulary. Keep the
// table compact; the corpus tests calibrate the admission margins.
const ENGLISH_PAIRS = new Set(
  (
    "ab ac ad ag ai al am an ap ar as at au av aw ay ba be bi bl bo br bu by " +
    "ca ce ch ci ck cl co cr ct cu cy da de di do dr ds du dy ea ec ed ee ef " +
    "eg ei el em en eo ep er es et eu ev ew ex ey fa fe ff fi fl fo fr ft fu " +
    "ga ge gh gi gl gn go gr gs gu ha he hi ho ht hu hy ia ib ic id ie if ig " +
    "il im in io ip ir is it iv iz ja je jo ju ke ki kl kn ks la ld le lf li " +
    "ll lm lo ls lt lu ly ma mb me mi mm mo mp ms mu my na nc nd ne ng ni nk " +
    "nn no ns nt nu ny oa ob oc od of og oi ok ol om on oo op or os ot ou ov " +
    "ow ox oy pa pe ph pi pl po pp pr ps pt pu qu ra rb rc rd re rf rg ri rk " +
    "rl rm rn ro rp rr rs rt ru ry sa sc se sh si sk sl sm sn so sp ss st su " +
    "sw sy ta te th ti tl tm to tr ts tt tu tw ty ua ub uc ud ue ug ui ul um " +
    "un up ur us ut va ve vi vo wa we wh wi wo wr xa xc xe xi xp xt ya ye yo"
  ).split(" "),
);

/** A normalized plausibility heuristic. Scores are not confidence percentages. */
function englishScore(value: string): number {
  const words = value.match(/[A-Za-z]+/g) ?? [];
  let letters = 0;
  let vowels = 0;
  let pairs = 0;
  let familiarPairs = 0;
  let mixedCaseLetters = 0;
  for (const word of words) {
    letters += word.length;
    const lower = word.toLowerCase();
    vowels += lower.match(/[aeiouy]/g)?.length ?? 0;
    if (!/^(?:[a-z]+|[A-Z][a-z]*|[A-Z]+)$/.test(word)) mixedCaseLetters += word.length;
    for (let index = 1; index < lower.length; index += 1) {
      pairs += 1;
      if (ENGLISH_PAIRS.has(lower.slice(index - 1, index + 1))) familiarPairs += 1;
    }
  }
  if (letters < 5 || letters / value.length < 0.65 || pairs === 0) return 0;
  const vowelRatio = vowels / letters;
  const vowelBalance = vowelRatio >= 0.2 && vowelRatio <= 0.65 ? 1 : 0;
  const punctuation = value.match(/[^A-Za-z0-9\s]/g)?.length ?? 0;
  return (
    0.7 * (familiarPairs / pairs) +
    0.15 * vowelBalance +
    0.15 * (1 - mixedCaseLetters / letters) -
    0.5 * (punctuation / value.length)
  );
}

function structuredText(value: string): boolean {
  const trimmed = value.trim();
  // A known executable plus an argument flag is useful technical text even
  // when numeric arguments/quotes lower its prose score. This recognizes a
  // command-shaped string; it never validates, executes, or trusts the command.
  if (
    /^(?:(?:powershell|pwsh|cmd)(?:\.exe)?|(?:ba|z)?sh|python(?:[23](?:\.\d+)?)?|curl|wget)\s+(?:-[A-Za-z][\s\S]*|\/[cC]\s+\S[\s\S]*)$/.test(
      trimmed,
    )
  )
    return true;
  if (/^[{[]/.test(trimmed)) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === "object") return true;
    } catch {
      // A brace by itself is not structured-content evidence.
    }
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      return url.hostname.includes(".") && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  return false;
}

function canonicalEncoding(original: string, decoded: string): boolean {
  const bytes = new TextEncoder().encode(decoded);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return (
    btoa(binary).replace(/=+$/, "") ===
    original.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")
  );
}

/**
 * Ambient admission only. Explicit decodeBase64 remains usable for safe text in
 * any language. No context, storage, model downloads, or network access.
 */
export function recognizeBase64Text(value: string): string | null {
  if (value.length > 16_384) return null;
  const original = value.trim();
  if (original.length < 7) return null;
  const decoded = decodeBase64(original);
  if (
    !decoded.ok ||
    decoded.output.trim().length < 5 ||
    !canonicalEncoding(original, decoded.output)
  )
    return null;
  if (structuredText(decoded.output)) return decoded.output;
  const outputScore = englishScore(decoded.output);
  const short = decoded.output.trim().length < 12;
  if (
    outputScore >= (short ? 0.8 : 0.7) &&
    outputScore - englishScore(original) >= (short ? 0.25 : 0.15)
  )
    return decoded.output;
  return null;
}

/** Suggestion-only wrapper over the same admission policy as ambient scanning. */
export function isConservativeBase64Text(value: string): boolean {
  return recognizeBase64Text(value) !== null;
}
