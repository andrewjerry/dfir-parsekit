import { LOCAL_TOOL_LIMITS } from "./lib/common.js";
import { parseLine } from "./parse.js";

const input = document.querySelector("#input");
const format = document.querySelector("#format");
const zone = document.querySelector("#zone");
const gutter = document.querySelector("#gutter");
const results = document.querySelector("#results");
const count = document.querySelector("#count");
const status = document.querySelector("#status");
const clear = document.querySelector("#clear");
const undo = document.querySelector("#undo");
const copy = document.querySelector("#copy");
const presets = document.querySelectorAll("[data-preset]");

const samples = {
  mixed: [
    "133500000000000000",
    "2024-01-17T16:20:03-05:00",
    "R2V0LVdpbkV2ZW50IC1Mb2dOYW1lIFNlY3VyaXR5",
    "sqlmap/1.9.10",
  ],
  timestamps: [
    "FILETIME: 133500000000000000",
    "Unix: 1705526400000",
    "WebKit: 133500000000000000",
    "HFS+: 3788371200",
    "Gregorian: 63841123200",
    "2024-01-17T16:20:00-05:00",
    "17/Jan/2024:21:20:00 +0000",
  ],
  base64: [
    "cG93ZXJzaGVsbC5leGUgLU5vUHJvZmlsZSAtQ29tbWFuZCB3aG9hbWk=",
    "QWJjMTIzNDU=",
    "YWJj=",
  ],
  agents: [
    "sqlmap/1.9.10",
    "Nuclei/3.4.0 (github.com/projectdiscovery/nuclei)",
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  ],
  refusals: ["2024-03-10 02:30:00", "YWJj=", "sqlmap/1.9.10 curl/7.68.0"],
};

const maxLines = 100;
const limit = document.querySelector("#limit");
limit.textContent = `Use up to ${maxLines} lines and ${LOCAL_TOOL_LIMITS.inputBytes / 1024} KiB per batch.`;
let previous;
let active;
let clipboardText;
let feedbackTimer;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function resultRow(number, text, result) {
  const row = node("details");
  if (result.issue) row.className = "issue";
  const summary = node("summary");
  const label = node("span", undefined, "mono");
  label.append(node("span", number), result.label);
  summary.append(label, node("strong", result.value));
  const fields = node("dl");
  for (const [key, value] of Object.entries({ Input: text, ...result.details })) {
    fields.append(node("dt", key), node("dd", typeof value === "object" ? JSON.stringify(value, null, 2) : value));
  }
  row.append(summary, fields);
  return row;
}

function render(preset) {
  active = preset;
  for (const button of presets) button.setAttribute("aria-pressed", String(button.dataset.preset === active));
  undo.hidden = !previous;
  clear.disabled = !input.value;
  zone.disabled = format.value === "base64" || format.value === "ua";
  clearTimeout(feedbackTimer);
  copy.querySelector("span").textContent = "Copy all";

  const raw = input.value;
  const lines = raw.length <= LOCAL_TOOL_LIMITS.inputBytes ? raw.split("\n", maxLines + 1) : [];
  const overLimit = !lines.length || lines.length > maxLines ||
    new TextEncoder().encode(raw).length > LOCAL_TOOL_LIMITS.inputBytes;
  const sourceZone = zone.value.trim() || "UTC";
  const context = {
    sourceZone: sourceZone.toUpperCase() === "UTC" ? "UTC" : sourceZone,
    referenceEpochNanoseconds: BigInt(Date.now()) * 1_000_000n,
  };
  const numbers = document.createDocumentFragment();
  const rows = document.createDocumentFragment();
  const output = [];
  let issues = 0;
  if (!overLimit) {
    for (const [index, line] of lines.entries()) {
      const number = String(index + 1).padStart(2, "0");
      // Mirror wrapping so a long string keeps its original line number.
      const marker = node("div", line || " ");
      marker.dataset.line = number;
      numbers.append(marker);
      const text = line.trim();
      if (!text) continue;
      const result = parseLine(text, format.value, context);
      if (result.issue) issues++;
      rows.append(resultRow(number, text, result));
      output.push(`${number}\t${result.label}\t${result.value}`);
    }
  }
  gutter.replaceChildren(numbers);
  gutter.scrollTop = input.scrollTop;
  const total = output.length;
  const message = overLimit ? limit.textContent : "Paste an artifact or choose a preset.";
  input.setAttribute("aria-invalid", String(overLimit));
  if (!total) rows.append(node("p", message));
  results.replaceChildren(rows);
  count.textContent = total;
  status.textContent = total ? `${total} results, ${issues} refused.` : message;
  clipboardText = output.join("\n");
  copy.disabled = !total;
}

function load(preset) {
  input.value = preset ? samples[preset].join("\n") : "";
  format.value = preset === "base64" ? "base64" : preset === "agents" ? "ua" : "auto";
  zone.value = preset === "refusals" ? "America/New_York" : "UTC";
  render(preset);
}

function remember() {
  if (input.value && !active) previous = { text: input.value, format: format.value, zone: zone.value };
}

for (const button of presets) {
  button.addEventListener("click", () => {
    remember();
    load(button.dataset.preset);
  });
}
for (const field of [input, format, zone]) {
  field.addEventListener("input", () => {
    previous = undefined;
    render();
  });
}
input.addEventListener("scroll", () => { gutter.scrollTop = input.scrollTop; });
clear.addEventListener("click", () => {
  remember();
  load();
  input.focus();
});
undo.addEventListener("click", () => {
  input.value = previous.text;
  format.value = previous.format;
  zone.value = previous.zone;
  previous = undefined;
  render();
  input.focus();
});
copy.addEventListener("click", async () => {
  const label = copy.querySelector("span");
  try {
    await navigator.clipboard.writeText(clipboardText);
    label.textContent = "Copied";
    status.textContent = "Results copied.";
  } catch {
    label.textContent = "Copy failed";
    status.textContent = "Clipboard unavailable. Select the results and copy manually.";
  }
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { label.textContent = "Copy all"; }, 2000);
});

load("mixed");
