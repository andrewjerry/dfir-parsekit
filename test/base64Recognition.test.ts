import { describe, expect, it } from "vitest";

import { decodeBase64, isConservativeBase64Text, recognizeBase64Text } from "../src/index.js";
import { BASE64_GIBBERISH, BASE64_NEGATIVE_WORDS, BASE64_POSITIVE_TEXT } from "./base64Corpus.js";

const encode = (value: string) => Buffer.from(value).toString("base64");

describe("ambient Base64 admission", () => {
  it.each(BASE64_NEGATIVE_WORDS)("leaves ordinary %s unchanged in three cases", (word) => {
    for (const input of [word, word.toLowerCase(), word.toUpperCase()]) {
      expect(recognizeBase64Text(input), input).toBeNull();
      expect(isConservativeBase64Text(input), input).toBe(false);
    }
  });

  it.each(BASE64_POSITIVE_TEXT)("retains useful decoded %s", (text) => {
    const standard = encode(text);
    const url = standard.replace(/\+/g, "-").replace(/\//g, "_");
    for (const input of [standard, standard.replace(/=+$/, ""), url]) {
      expect(recognizeBase64Text(input), input).toBe(text);
      expect(isConservativeBase64Text(input)).toBe(true);
    }
  });

  it.each(BASE64_GIBBERISH)("refuses safe but implausible decoded %s", (text) => {
    const input = encode(text);
    expect(decodeBase64(input)).toMatchObject({ ok: true, output: text });
    expect(recognizeBase64Text(input)).toBeNull();
  });

  it.each([
    "aGVsbG8===", // excessive padding
    "aGVsbG9=", // nonzero unused padding bits; permissive atob accepts it
    "aGVsbG8=x", // trailing junk
    "aGVsbG8!", // invalid alphabet
    "AAECAwQFBgcICQ==", // control bytes
    "/v//////", // invalid UTF-8
    "1234567890123456789012345678901234", // ordinary numeric identifier
  ])("refuses malformed or unsafe %s", (input) => {
    expect(recognizeBase64Text(input)).toBeNull();
  });

  it("keeps short ambiguous and non-English text available to the explicit decoder", () => {
    for (const text of ["ok", "yes", "こんにちは", "résumé", '"{-jYfz{l']) {
      const input = encode(text);
      expect(decodeBase64(input)).toMatchObject({ ok: true, output: text });
      expect(recognizeBase64Text(input)).toBeNull();
    }
  });

  it("does not treat incomplete JSON or URL-shaped noise as validated structure", () => {
    for (const text of ['{"qzx":', "[1,2,", "https://", "https://x", "{qzx!?}"]) {
      expect(recognizeBase64Text(encode(text))).toBeNull();
    }
  });

  it("bounds admission at the largest candidate", () => {
    const text = "hello world ".repeat(1024);
    const input = encode(text);
    expect(input).toHaveLength(16_384);
    expect(recognizeBase64Text(input)).toBe(text);
    expect(recognizeBase64Text(encode(`${text}hello`))).toBeNull();
  });
});
