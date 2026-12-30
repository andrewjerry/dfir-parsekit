/** Shared bounds and result contract for pure browser-local transforms. */
export const LOCAL_TOOL_LIMITS = {
  inputBytes: 64 * 1024,
  outputBytes: 256 * 1024,
  base64Depth: 3,
  cidrBits: 128,
} as const;

export type ToolResult =
  | { readonly ok: true; readonly output: string; readonly detail?: string }
  | { readonly ok: false; readonly error: string };

export function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function validateInput(value: string): ToolResult | null {
  return byteLength(value) > LOCAL_TOOL_LIMITS.inputBytes
    ? { ok: false, error: "Input exceeds the 64 KiB local-tool limit." }
    : null;
}

export function createToolResult(value: string, detail?: string): ToolResult {
  if (byteLength(value) > LOCAL_TOOL_LIMITS.outputBytes)
    return { ok: false, error: "Output exceeds the 256 KiB local-tool limit." };
  return { ok: true, output: value, ...(detail ? { detail } : {}) };
}
