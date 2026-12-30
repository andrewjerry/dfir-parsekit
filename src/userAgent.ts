/**
 * A deliberately small user-agent grammar. It identifies only code-reviewed
 * product tokens and never guesses from arbitrary prose or client hints.
 */

export const USER_AGENT_PARSER_CONTRACT_VERSION = "5" as const;

export const USER_AGENT_PARSER_LIMITS = {
  inputBytes: 16 * 1024,
  productTokens: 64,
} as const;

type BrowserFamily =
  | "Chrome"
  | "Edge"
  | "Firefox"
  | "Opera"
  | "Safari"
  | "Samsung Internet"
  | "Internet Explorer"
  | "Chromium"
  | "Silk"
  | "Google app"
  | "Yandex Browser"
  | "Pale Moon"
  | "Waterfox"
  | "SeaMonkey"
  | "Iceweasel"
  | "IceDragon"
  | "Maxthon"
  | "Puffin"
  | "PhantomJS"
  | "Coc Coc"
  | "Baidu Browser"
  | "AOL"
  | "Facebook app"
  | "Pinterest app"
  | "OverDrive"
  | "Sogou"
  | "TheWorld"
  | "Vivaldi"
  | "Huawei Browser"
  | "Android browser"
  | "Brave";

type OsFamily =
  | "Android"
  | "ChromeOS"
  | "iOS"
  | "Linux"
  | "macOS"
  | "Windows"
  | "Windows Phone"
  | "PlayStation"
  | "HarmonyOS"
  | "Kali Linux"
  | "Parrot OS";

type BotFamily =
  | "Baiduspider"
  | "Bingbot"
  | "Discordbot"
  | "DuckDuckBot"
  | "Facebook crawler"
  | "Googlebot"
  | "Slackbot"
  | "YandexBot"
  | "GPTBot"
  | "OAI-SearchBot"
  | "ChatGPT-User"
  | "ClaudeBot"
  | "Claude-SearchBot"
  | "Claude-User"
  | "PerplexityBot"
  | "Perplexity-User"
  | "KimiBot"
  | "MoonshotBot"
  | "Bravebot"
  | "DeepSeekBot"
  | "UnifiedPaths"
  | "BingPreview"
  | "MSN media bot"
  | "sqlmap"
  | "Nikto"
  | "ffuf"
  | "gobuster"
  | "Nuclei"
  | "Burp Suite"
  | "TruffleHog"
  | "Scrapy"
  | "curl"
  | "Wget"
  | "HTTPie"
  | "python-requests"
  | "DuckAssistBot"
  | "Amazonbot"
  | "CCBot";

/** A deliberately narrow device distinction; OS remains the canonical host. */
type DeviceFamily = "iPad" | "iPhone";

interface UserAgentProduct<TFamily extends string> {
  readonly family: TFamily;
  readonly version?: string;
  readonly versions?: readonly string[];
}

interface UserAgentResultBase {
  readonly contractVersion: typeof USER_AGENT_PARSER_CONTRACT_VERSION;
}

export type UserAgentParseResult =
  | (UserAgentResultBase & {
      readonly outcome: "parsed";
      readonly confidence: "high";
      readonly browser?: UserAgentProduct<BrowserFamily>;
      readonly os?: UserAgentProduct<OsFamily>;
      readonly device?: UserAgentProduct<DeviceFamily>;
      readonly bot?: UserAgentProduct<BotFamily>;
    })
  | (UserAgentResultBase & {
      readonly outcome: "ambiguous";
      readonly confidence: "none";
      readonly alternatives: {
        readonly browsers: readonly UserAgentProduct<BrowserFamily>[];
        readonly bots: readonly UserAgentProduct<BotFamily>[];
        readonly operatingSystems: readonly UserAgentProduct<OsFamily>[];
        readonly device?: UserAgentProduct<DeviceFamily>;
      };
      readonly reason:
        | "conflicting-bot-signals"
        | "conflicting-browser-signals"
        | "conflicting-os-signals"
        | "conflicting-versions";
    })
  | (UserAgentResultBase & {
      readonly outcome: "unknown";
      readonly confidence: "none";
      readonly reason: "empty" | "malformed" | "oversized" | "unsupported";
    });

interface ProductSpec<TFamily extends string> {
  readonly family: TFamily;
  readonly tokens: readonly string[];
}

interface BotSpec extends ProductSpec<BotFamily> {
  /** Explicit parsing still supports these tokens without discovering them in prose. */
  readonly discovery?: "explicit";
  readonly standaloneForm?: "spaced-version";
}

const BOT_SPECS: readonly BotSpec[] = [
  { family: "sqlmap", tokens: ["sqlmap/"] },
  { family: "Nikto", tokens: ["Nikto/", "nikto/"] },
  {
    family: "ffuf",
    tokens: ["ffuf/", "Fuzz Faster U Fool v"],
    standaloneForm: "spaced-version",
  },
  { family: "gobuster", tokens: ["gobuster/"] },
  { family: "Nuclei", tokens: ["Nuclei/", "nuclei/"] },
  {
    family: "Burp Suite",
    tokens: ["BurpSuite/", "Burp/", "Burp Suite/"],
    standaloneForm: "spaced-version",
  },
  {
    family: "TruffleHog",
    tokens: ["TruffleHog/", "TruffleHog"],
  },
  { family: "Scrapy", tokens: ["Scrapy/"] },
  { family: "curl", tokens: ["curl/"] },
  { family: "Wget", tokens: ["Wget/"] },
  { family: "HTTPie", tokens: ["HTTPie/"] },
  { family: "python-requests", tokens: ["python-requests/"] },
  { family: "DuckAssistBot", tokens: ["DuckAssistBot/"] },
  { family: "Amazonbot", tokens: ["Amazonbot/"] },
  { family: "CCBot", tokens: ["CCBot/"] },
  ...(
    [
      "GPTBot",
      "OAI-SearchBot",
      "ChatGPT-User",
      "ClaudeBot",
      "Claude-SearchBot",
      "Claude-User",
      "PerplexityBot",
      "Perplexity-User",
      "KimiBot",
      "MoonshotBot",
      "Bravebot",
      "DeepSeekBot",
    ] as const
  ).map((family) => ({ family, tokens: [`${family}/`] })),
  { family: "UnifiedPaths", tokens: ["UnifiedPaths/"], discovery: "explicit" },
  { family: "BingPreview", tokens: ["BingPreview/"], discovery: "explicit" },
  {
    family: "MSN media bot",
    tokens: ["MsnBot-Media /", "msnbot-media/"],
    discovery: "explicit",
  },
  { family: "Googlebot", tokens: ["Googlebot/"] },
  { family: "Bingbot", tokens: ["bingbot/"] },
  { family: "DuckDuckBot", tokens: ["DuckDuckBot/"] },
  { family: "YandexBot", tokens: ["YandexBot/"] },
  { family: "Baiduspider", tokens: ["Baiduspider/"] },
  { family: "Facebook crawler", tokens: ["facebookexternalhit/"] },
  { family: "Slackbot", tokens: ["Slackbot-LinkExpanding ", "Slackbot/"] },
  { family: "Discordbot", tokens: ["Discordbot/"] },
];

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

// These internal span grammars consume the same catalog as identity parsing.
// Keep explicit-only tokens out of embedded prose discovery.
const embeddedTokens = BOT_SPECS.filter((spec) => spec.discovery !== "explicit")
  .flatMap((spec) => spec.tokens)
  .filter((token) => /^[A-Za-z][A-Za-z0-9._-]*(?:\/| )$/u.test(token));
const specialTokens = embeddedTokens.filter((token) => token.endsWith(" "));
const namedForms = BOT_SPECS.flatMap((spec) => {
  if (spec.standaloneForm === "spaced-version")
    return spec.tokens
      .filter((token) => /\s/u.test(token))
      .map((token) => `${escapePattern(token)}[0-9][A-Za-z0-9._+-]*`);
  return [];
});

export const userAgentProductStart = new RegExp(
  `(?<![A-Za-z0-9/_.-])(?:Mozilla/[45]\\.0(?![A-Za-z0-9/._-])|(?:${embeddedTokens.map(escapePattern).join("|")})(?=[0-9]))`,
  "gu",
);
export const userAgentNamedValue = new RegExp(
  `^(?:\\s*["']?(?:user[_ -]?agent|http_user_agent|useragent)["']?\\s*[:=]\\s*["']?\\s*|\\s*)((?:${namedForms.join("|")}))(["']?,?\\s*)$`,
  "iu",
);
export const userAgentSpecialProduct = new RegExp(
  `^(?:${specialTokens.map(escapePattern).join("|")})[0-9.]+`,
  "u",
);

const DISTINCT_BROWSER_SPECS: readonly ProductSpec<BrowserFamily>[] = [
  { family: "Edge", tokens: ["EdgiOS/", "EdgA/", "Edg/", "Edge/"] },
  { family: "Opera", tokens: ["OPR/", "Opera/", "Opera "] },
  { family: "Samsung Internet", tokens: ["SamsungBrowser/"] },
  { family: "Chromium", tokens: ["Chromium/"] },
  { family: "Silk", tokens: ["Silk/"] },
  { family: "Google app", tokens: ["GSA/"] },
  { family: "Yandex Browser", tokens: ["YaBrowser/"] },
  { family: "Pale Moon", tokens: ["PaleMoon/"] },
  { family: "Waterfox", tokens: ["Waterfox/"] },
  { family: "SeaMonkey", tokens: ["SeaMonkey/"] },
  { family: "Iceweasel", tokens: ["Iceweasel/"] },
  { family: "IceDragon", tokens: ["IceDragon/"] },
  { family: "Maxthon", tokens: ["Maxthon/"] },
  { family: "Puffin", tokens: ["Puffin/"] },
  { family: "PhantomJS", tokens: ["PhantomJS/"] },
  { family: "Coc Coc", tokens: ["coc_coc_browser/"] },
  { family: "Baidu Browser", tokens: ["BIDUBrowser/"] },
  { family: "AOL", tokens: ["AOL/"] },
  { family: "Facebook app", tokens: ["FBAV/"] },
  { family: "Pinterest app", tokens: ["Pinterest/"] },
  { family: "OverDrive", tokens: ["OverDrive Media Console/"] },
  { family: "Sogou", tokens: ["SE 2.X MetaSr"] },
  { family: "TheWorld", tokens: ["TheWorld "] },
  { family: "Vivaldi", tokens: ["Vivaldi/"] },
  { family: "Huawei Browser", tokens: ["HuaweiBrowser/"] },
  { family: "Brave", tokens: ["Brave/", "Brave"] },
];

const VERSION_TOKEN_GROUPS: readonly (readonly string[])[] = [
  ...BOT_SPECS.map((spec) => spec.tokens),
  ...DISTINCT_BROWSER_SPECS.map((spec) => spec.tokens),
  ["MSIE "],
  ["IEMobile/"],
  ["FxiOS/", "Firefox/"],
  ["CriOS/", "Chrome/"],
  ["Version/"],
  ["Windows NT "],
  ["Android "],
  ["CPU iPhone OS ", "CPU OS ", "iPhone OS "],
  ["Mac OS X "],
];

const WINDOWS_VERSIONS: Readonly<Record<string, string>> = {
  "10.0": "10 or later",
  "6.3": "8.1",
  "6.2": "8",
  "6.1": "7",
  "6.0": "Vista",
  "5.2": "XP x64 or Server 2003",
  "5.1": "XP",
  "5.0": "2000",
};

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function unknown(
  reason: Extract<UserAgentParseResult, { outcome: "unknown" }>["reason"],
): UserAgentParseResult {
  return {
    contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
    outcome: "unknown",
    confidence: "none",
    reason,
  };
}

function ambiguous(
  reason: Extract<UserAgentParseResult, { outcome: "ambiguous" }>["reason"],
  alternatives: Extract<UserAgentParseResult, { outcome: "ambiguous" }>["alternatives"],
): UserAgentParseResult {
  return {
    contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
    outcome: "ambiguous",
    alternatives,
    confidence: "none",
    reason,
  };
}

function versionAfter(value: string, token: string): string | undefined {
  let start = value.indexOf(token);
  while (start >= 0 && start > 0 && !/[\s(;[]/u.test(value[start - 1] ?? "")) {
    start = value.indexOf(token, start + token.length);
  }
  if (start < 0) return undefined;
  const candidate = value.slice(start + token.length).match(/^\d+(?:[._]\d+){0,3}/)?.[0];
  return candidate?.replaceAll("_", ".");
}

function hasConflictingVersions(value: string): boolean {
  return VERSION_TOKEN_GROUPS.some((tokens) => {
    const versions = new Set<string>();
    for (const token of tokens) {
      let offset = 0;
      while (offset < value.length) {
        const position = value.indexOf(token, offset);
        if (position < 0) break;
        if (position > 0 && !/[\s(;[]/u.test(value[position - 1] ?? "")) {
          offset = position + token.length;
          continue;
        }
        const version = versionAfter(value.slice(position), token);
        if (version) versions.add(version);
        offset = position + token.length;
      }
    }
    return versions.size > 1;
  });
}

function productFromSpec<TFamily extends string>(
  value: string,
  spec: ProductSpec<TFamily>,
): UserAgentProduct<TFamily> | undefined {
  const versions = new Set<string>();
  let found = false;
  for (const token of spec.tokens) {
    let offset = 0;
    while (offset < value.length) {
      const position = value.indexOf(token, offset);
      if (position < 0) break;
      if (position > 0 && !/[\s(;[]/u.test(value[position - 1] ?? "")) {
        offset = position + token.length;
        continue;
      }
      // Brave's marker in the reviewed iOS form is a terminal vendor suffix,
      // not a product/version token or a word to infer from surrounding prose.
      if (token === "Brave" && value.slice(position + token.length).trim() !== "") {
        offset = position + token.length;
        continue;
      }
      const after = value[position + token.length];
      if (
        !token.endsWith("/") &&
        !token.endsWith(" ") &&
        token !== "Fuzz Faster U Fool v" &&
        after !== undefined &&
        !/[\s;)\]]/u.test(after)
      ) {
        offset = position + token.length;
        continue;
      }
      found = true;
      const version = versionAfter(value.slice(position), token);
      if (version) versions.add(version);
      offset = position + token.length;
    }
  }
  if (!found) return undefined;
  const version = [...versions][0];
  return {
    family: spec.family,
    ...(version ? { version } : {}),
    ...(versions.size > 1 ? { versions: [...versions] } : {}),
  };
}

function distinctProducts<TFamily extends string>(
  products: readonly (UserAgentProduct<TFamily> | undefined)[],
): readonly UserAgentProduct<TFamily>[] {
  const result = new Map<TFamily, UserAgentProduct<TFamily>>();
  for (const product of products) {
    if (!product) continue;
    const prior = result.get(product.family);
    if (prior?.version && product.version && prior.version !== product.version) return [];
    result.set(product.family, prior?.version ? prior : product);
  }
  return [...result.values()];
}

function parseBots(value: string): readonly UserAgentProduct<BotFamily>[] {
  return distinctProducts(BOT_SPECS.map((spec) => productFromSpec(value, spec)));
}

function parseBrowsers(value: string): readonly UserAgentProduct<BrowserFamily>[] {
  const specific = DISTINCT_BROWSER_SPECS.map((spec) => productFromSpec(value, spec));
  // IE compatibility mode advertises an older MSIE number; rv is the engine
  // version when Trident is present, not the compatibility target.
  const trident = productFromSpec(value, {
    family: "Internet Explorer",
    tokens: ["Trident/"],
  });
  const ieVersion = trident
    ? (versionAfter(value, "rv:") ??
      versionAfter(value, "IEMobile/") ??
      ({ "7.0": "11.0", "6.0": "10.0", "5.0": "9.0" } as Readonly<Record<string, string>>)[
        versionAfter(value, "Trident/") ?? ""
      ] ??
      versionAfter(value, "MSIE "))
    : (versionAfter(value, "IEMobile/") ?? versionAfter(value, "MSIE "));
  const ie = ieVersion ? { family: "Internet Explorer" as const, version: ieVersion } : undefined;
  const hasSpecific = specific.some(Boolean) || Boolean(ie);
  const firefox = hasSpecific
    ? undefined
    : productFromSpec(value, {
        family: "Firefox",
        tokens: ["FxiOS/", "Firefox/"],
      });
  const chrome = hasSpecific
    ? undefined
    : productFromSpec(value, {
        family: "Chrome",
        tokens: ["CriOS/", "Chrome/"],
      });
  const safari =
    hasSpecific ||
    firefox ||
    chrome ||
    !productFromSpec(value, { family: "Safari", tokens: ["Safari/"] })
      ? undefined
      : productFromSpec(value, {
          family: /\bAndroid\b/u.test(value) ? "Android browser" : "Safari",
          tokens: ["Version/"],
        });
  return distinctProducts([...specific, ie, chrome, firefox, safari]);
}

function parseOperatingSystems(value: string): readonly UserAgentProduct<OsFamily>[] {
  const phoneVersion = versionAfter(value, "Windows Phone ");
  const phone = phoneVersion
    ? { family: "Windows Phone" as const, version: phoneVersion }
    : undefined;
  const playstation = /\bPlayStation (?:4|3|Vita)\b/u.test(value)
    ? { family: "PlayStation" as const }
    : undefined;
  const windowsToken = phone ? undefined : versionAfter(value, "Windows NT ");
  const windows = windowsToken
    ? {
        family: "Windows" as const,
        version: WINDOWS_VERSIONS[windowsToken] ?? windowsToken,
      }
    : undefined;
  const chromeOsVersion = versionAfter(value, "CrOS ");
  const chromeOs = /\bCrOS /u.test(value)
    ? {
        family: "ChromeOS" as const,
        ...(chromeOsVersion ? { version: chromeOsVersion } : {}),
      }
    : undefined;
  const harmonyVersion = versionAfter(value, "HarmonyOS ");
  const harmony = /\bHarmonyOS(?:[ ;)]|$)/u.test(value)
    ? {
        family: "HarmonyOS" as const,
        ...(harmonyVersion ? { version: harmonyVersion } : {}),
      }
    : undefined;
  const androidVersion = versionAfter(value, "Android ");
  const android =
    !harmony && /\bAndroid(?:[ ;)]|$)/.test(value)
      ? {
          family: "Android" as const,
          ...(androidVersion ? { version: androidVersion } : {}),
        }
      : undefined;
  const iosVersion =
    versionAfter(value, "CPU iPhone OS ") ??
    versionAfter(value, "CPU OS ") ??
    versionAfter(value, "iPhone OS ");
  const ios = iosVersion ? { family: "iOS" as const, version: iosVersion } : undefined;
  const macVersion = ios ? undefined : versionAfter(value, "Mac OS X ");
  const mac = /\bMacintosh\b/u.test(value)
    ? {
        family: "macOS" as const,
        ...(macVersion ? { version: macVersion } : {}),
      }
    : undefined;
  const distributions = distinctProducts<OsFamily>([
    productFromSpec(value, {
      family: "Kali Linux" as const,
      tokens: ["Kali/", "Kali"],
    }),
    productFromSpec(value, {
      family: "Parrot OS" as const,
      tokens: ["Parrot/", "Parrot"],
    }),
  ]);
  const linux =
    !android && !harmony && !chromeOs && !distributions.length && /\bLinux\b/.test(value)
      ? { family: "Linux" as const }
      : undefined;
  return distinctProducts<OsFamily>([
    phone,
    playstation,
    harmony,
    windows,
    chromeOs,
    android,
    ios,
    mac,
    linux,
    ...distributions,
  ]);
}

function parseDevice(value: string): UserAgentProduct<DeviceFamily> | undefined {
  const version =
    versionAfter(value, "CPU iPhone OS ") ??
    versionAfter(value, "CPU OS ") ??
    versionAfter(value, "iPhone OS ");
  if (!version) return undefined;
  return /\biPad\b/u.test(value)
    ? { family: "iPad", version }
    : /\biPhone\b/u.test(value)
      ? { family: "iPhone", version }
      : undefined;
}

function hasUnsafeCharacters(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 32 || (code >= 127 && code <= 159);
  });
}

/** Parses a bounded explicit user-agent value without browser or network state. */
export function parseUserAgent(value: string): UserAgentParseResult {
  if (value.length === 0 || value.trim().length === 0) return unknown("empty");
  if (byteLength(value) > USER_AGENT_PARSER_LIMITS.inputBytes) return unknown("oversized");
  if (hasUnsafeCharacters(value)) return unknown("malformed");

  const bots = parseBots(value);
  const productTokens = value.match(/[A-Za-z][A-Za-z0-9._-]*\/[^\s();]{1,64}/g) ?? [];
  if (
    (productTokens.length === 0 && !bots.length) ||
    productTokens.length > USER_AGENT_PARSER_LIMITS.productTokens
  )
    return unknown(productTokens.length === 0 ? "malformed" : "oversized");
  const operatingSystems = parseOperatingSystems(value);
  const browsers = parseBrowsers(value);
  const device = parseDevice(value);
  const alternatives = {
    browsers,
    bots,
    operatingSystems,
    ...(device ? { device } : {}),
  };
  if (bots.length > 1) return ambiguous("conflicting-bot-signals", alternatives);
  if (operatingSystems.length > 1) return ambiguous("conflicting-os-signals", alternatives);
  if (!bots.length && browsers.length > 1)
    return ambiguous("conflicting-browser-signals", alternatives);
  if (hasConflictingVersions(value)) return ambiguous("conflicting-versions", alternatives);
  const bot = bots[0];
  if (bot) {
    return {
      contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
      outcome: "parsed",
      confidence: "high",
      bot,
      ...(operatingSystems[0] ? { os: operatingSystems[0] } : {}),
      ...(device ? { device } : {}),
    };
  }
  if (!browsers[0] && !operatingSystems[0]) return unknown("unsupported");

  return {
    contractVersion: USER_AGENT_PARSER_CONTRACT_VERSION,
    outcome: "parsed",
    confidence: "high",
    ...(browsers[0] ? { browser: browsers[0] } : {}),
    ...(operatingSystems[0] ? { os: operatingSystems[0] } : {}),
    ...(device ? { device } : {}),
  };
}
