/**
 * In-house visitor classifier for the Audience report: device type, OS and browser from Client Hints
 * first and the User-Agent string second, plus bot / headless / prefetch detection. Pure functions
 * (no request objects) so they are unit-tested in isolation and the route handler stays thin.
 *
 * Coarse on purpose: the report needs "mobile / tablet / desktop", seven browser families and six
 * OS families, not versions or models. Everything unrecognised is `other`, never a guess.
 */

export type DeviceType = "mobile" | "tablet" | "desktop";
export type OsFamily = "android" | "ios" | "windows" | "macos" | "linux" | "other";
export type BrowserFamily = "chrome" | "safari" | "firefox" | "edge" | "samsung" | "opera" | "other";

/** The request signals the classifier reads. Header values are the raw strings (or `null`). */
export interface VisitorSignals {
    userAgent: string | null;
    /** `Sec-CH-UA` — the brand list, e.g. `"Chromium";v="124", "Google Chrome";v="124"`. */
    chUa?: string | null;
    /** `Sec-CH-UA-Mobile` — `?1` / `?0`. */
    chMobile?: string | null;
    /** `Sec-CH-UA-Platform` — `"Android"`, `"Windows"`, … (quoted). */
    chPlatform?: string | null;
    /** `navigator.maxTouchPoints` from the beacon: tells an iPad in desktop mode from a Mac. */
    touchPoints?: number | null;
}

export interface VisitorClass {
    device: DeviceType;
    os: OsFamily;
    browser: BrowserFamily;
}

const unquote = (value: string | null | undefined): string => (value ?? "").trim().replace(/^"|"$/g, "");

const PLATFORM_HINTS: Record<string, OsFamily> = {
    android: "android",
    ios: "ios",
    windows: "windows",
    macos: "macos",
    linux: "linux",
};

/** OS from `Sec-CH-UA-Platform`, or `null` when the hint is missing / unknown. */
function osFromHint(platform: string | null | undefined): OsFamily | null {
    const value = unquote(platform).toLowerCase();
    if (!value) return null;
    return PLATFORM_HINTS[value] ?? "other";
}

/** OS from the UA string. Android before Linux (Android UAs say "Linux; Android"). */
function osFromUa(ua: string): OsFamily {
    if (/Android/i.test(ua)) return "android";
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
    if (/Windows NT|Windows Phone|Win64|Win32/i.test(ua)) return "windows";
    if (/CrOS/.test(ua)) return "other";
    if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
    if (/Linux|X11/i.test(ua)) return "linux";
    return "other";
}

/** iPadOS Safari asks for desktop sites with a Mac UA; only touch support gives it away. */
function isIpadInDesktopMode(ua: string, touchPoints: number | null | undefined): boolean {
    return /Macintosh/i.test(ua) && (touchPoints ?? 0) > 1;
}

/** Device type from the UA string (and touch points for the iPad case). */
function deviceFromUa(ua: string, touchPoints: number | null | undefined): DeviceType {
    if (/iPad|Tablet|PlayBook|Silk|Kindle|Nexus (7|9|10)\b/i.test(ua)) return "tablet";
    if (isIpadInDesktopMode(ua, touchPoints)) return "tablet";
    if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "mobile" : "tablet";
    if (/Mobi|iPhone|iPod|Windows Phone|Opera Mini|BlackBerry|IEMobile/i.test(ua)) return "mobile";
    return "desktop";
}

/** Browser family from the `Sec-CH-UA` brand list, or `null` when the hint says nothing specific. */
function browserFromHint(chUa: string | null | undefined): BrowserFamily | null {
    if (!chUa) return null;
    const brands = chUa.toLowerCase();
    if (brands.includes("samsung internet")) return "samsung";
    if (brands.includes("microsoft edge")) return "edge";
    if (brands.includes("opera")) return "opera";
    if (brands.includes("google chrome")) return "chrome";
    return null;
}

/** Browser family from the UA string. Order matters: every Chromium fork also says "Chrome". */
function browserFromUa(ua: string): BrowserFamily {
    if (/SamsungBrowser/i.test(ua)) return "samsung";
    if (/\bOPR\/|Opera|OPiOS|OPT\//i.test(ua)) return "opera";
    if (/\bEdg(e|A|iOS)?\//i.test(ua)) return "edge";
    if (/Firefox\/|FxiOS/i.test(ua)) return "firefox";
    if (/Instagram|FBAN|FBAV|YaBrowser|UCBrowser|Vivaldi|Brave/i.test(ua)) return "other";
    if (/CriOS|Chrome\/|Chromium\//i.test(ua)) return "chrome";
    if (/Safari\//i.test(ua) && /Version\//i.test(ua)) return "safari";
    return "other";
}

/**
 * Classify a visitor. Client Hints win where Chromium sends them (they survive UA reduction,
 * which freezes Android UAs to "Android 10; K"); the UA string covers Safari and Firefox, which
 * send no hints. `Sec-CH-UA-Mobile: ?0` on Android is a tablet (Chrome on a tablet reports ?0).
 */
export function classifyVisitor(signals: VisitorSignals): VisitorClass {
    const ua = signals.userAgent ?? "";
    const hintOs = osFromHint(signals.chPlatform);
    const os = hintOs && hintOs !== "other" ? hintOs : osFromUa(ua);

    let device = deviceFromUa(ua, signals.touchPoints);
    const mobileHint = signals.chMobile?.trim();
    if (mobileHint === "?1") device = "mobile";
    else if (mobileHint === "?0" && device === "mobile") device = os === "android" ? "tablet" : "desktop";

    const browser = browserFromHint(signals.chUa) ?? browserFromUa(ua);
    return { device, os: device === "tablet" && os === "macos" ? "ios" : os, browser };
}

/**
 * Crawlers, link-preview fetchers, uptime probes, HTTP libraries and automation. A visitor whose UA
 * matches is never counted. Kept as one readable list; an unknown bot that slips through also has
 * to run JavaScript, keep a cookie and send a same-origin beacon, which most never do.
 */
const BOT_PATTERN = new RegExp(
    [
        "bot\\b",
        "bot/",
        "crawl",
        "spider",
        "slurp",
        "mediapartners",
        "adsbot",
        "bingpreview",
        "facebookexternalhit",
        "facebookcatalog",
        "embedly",
        "quora link preview",
        "whatsapp/",
        "telegrambot",
        "vkshare",
        "skypeuripreview",
        "lighthouse",
        "pagespeed",
        "gtmetrix",
        "pingdom",
        "uptime",
        "statuscake",
        "site24x7",
        "headless",
        "phantomjs",
        "puppeteer",
        "playwright",
        "selenium",
        "webdriver",
        "cypress",
        "python-requests",
        "python-urllib",
        "aiohttp",
        "curl/",
        "wget",
        "go-http-client",
        "okhttp",
        "java/",
        "apache-httpclient",
        "axios",
        "node-fetch",
        "undici",
        "libwww",
        "scrapy",
        "httpie",
        "postmanruntime",
        "insomnia",
    ].join("|"),
    "i",
);

/** Whether a User-Agent belongs to a bot, a headless browser or an HTTP library. An empty UA is a bot. */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
    const ua = (userAgent ?? "").trim();
    if (ua.length < 12) return true;
    return BOT_PATTERN.test(ua);
}

/**
 * Whether a request is a speculative load rather than a person looking at the page: browser
 * prefetch / prerender (`Sec-Purpose`, the legacy `Purpose` / `X-Purpose` / `X-Moz`) and Next's own
 * router prefetch (`Next-Router-Prefetch`). The beacon also waits out `document.prerendering`, so
 * this is the server-side backstop.
 */
export function isPrefetchRequest(get: (name: string) => string | null): boolean {
    const purpose = `${get("sec-purpose") ?? ""} ${get("purpose") ?? ""} ${get("x-purpose") ?? ""} ${get("x-moz") ?? ""}`;
    if (/prefetch|prerender|preview/i.test(purpose)) return true;
    return get("next-router-prefetch") !== null;
}
