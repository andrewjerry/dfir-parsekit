import {
  byteLength,
  createToolResult,
  LOCAL_TOOL_LIMITS,
  type ToolResult,
  validateInput,
} from "./common.js";

function utf8(bytesValue: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytesValue);
  } catch {
    return null;
  }
}

function hasUnsafeControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159);
  });
}

/** Strict standard/Base64url decoding. Binary and malformed output is refused. */
export function decodeBase64(value: string, depth = 1): ToolResult {
  const invalid = validateInput(value);
  if (invalid) return invalid;
  if (!Number.isInteger(depth) || depth < 1 || depth > LOCAL_TOOL_LIMITS.base64Depth)
    return { ok: false, error: "Base64 depth must be between 1 and 3." };
  let current = value.trim();
  const seen = new Set<string>();
  for (let layer = 0; layer < depth; layer += 1) {
    if (seen.has(current)) return { ok: false, error: "Base64 decode cycle detected." };
    seen.add(current);
    if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(current) || current.length === 0)
      return { ok: false, error: "Input is not strict Base64 or Base64url." };
    const normalized = current.replace(/-/g, "+").replace(/_/g, "/");
    if (
      normalized.includes("=") &&
      (!/^[^=]+={1,2}$/.test(normalized) || normalized.length % 4 !== 0)
    )
      return { ok: false, error: "Base64 padding is malformed." };
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    try {
      const binary = atob(padded);
      const decoded = utf8(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
      if (decoded === null)
        return {
          ok: false,
          error: "Decoded bytes are not UTF-8 text; binary output is not displayed.",
        };
      if (hasUnsafeControlCharacter(decoded))
        return {
          ok: false,
          error: "Decoded bytes are binary/control data, not safe text output.",
        };
      current = decoded;
    } catch {
      return { ok: false, error: "Base64 decoding failed." };
    }
    if (byteLength(current) > LOCAL_TOOL_LIMITS.outputBytes)
      return {
        ok: false,
        error: "Decoded output exceeds the 256 KiB local-tool limit.",
      };
  }
  return createToolResult(current, `Decoded locally (${depth} layer${depth === 1 ? "" : "s"}).`);
}

export function urlEncode(value: string): ToolResult {
  const invalid = validateInput(value);
  return invalid ?? createToolResult(encodeURIComponent(value));
}

export function urlDecode(value: string): ToolResult {
  const invalid = validateInput(value);
  if (invalid) return invalid;
  try {
    return createToolResult(decodeURIComponent(value));
  } catch {
    return { ok: false, error: "URL escape sequence is malformed." };
  }
}
