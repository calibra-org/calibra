/**
 * Traffic-source classifier for the Audience report, tuned for Iranian shops: where a visit came
 * from, as a coarse category plus a short name. UTM tags win (our own SMS / email links carry
 * them), then ad click ids, then the referrer host. Only the category and a short name leave this
 * module; the referrer URL itself is never stored (its path and query can carry personal data).
 */

export type SourceCategory = "direct" | "search" | "social" | "marketplace" | "campaign" | "referral";

export interface TrafficSource {
    source: SourceCategory;
    /** Short lowercase name (`google`, `instagram`, `torob`, `sms`, or a referring host); `null` for direct. */
    sourceName: string | null;
    /** `utm_campaign`, trimmed and capped; `null` when absent. */
    campaign: string | null;
}

export interface SourceInput {
    /** `document.referrer` of the landing page (empty for typed / bookmarked visits and most apps). */
    referrer: string | null | undefined;
    /** The landing URL's query string (with or without the leading `?`). */
    search: string | null | undefined;
    /** The shop's own host: a referrer from it is an internal hop, i.e. direct. */
    shopHost: string | null | undefined;
}

interface KnownSite {
    category: Exclude<SourceCategory, "direct" | "referral">;
    name: string;
    /** Registrable-domain stems; a host matches when it equals one or ends with `.<stem>`. */
    domains: string[];
}

/**
 * Known referrers. Order is irrelevant: domains don't overlap. Google matches every country TLD
 * (`google.co.uk`, `google.com.tr`, …) through {@link matchesGoogle}.
 */
const KNOWN_SITES: KnownSite[] = [
    { category: "search", name: "bing", domains: ["bing.com"] },
    { category: "search", name: "yandex", domains: ["yandex.ru", "yandex.com", "yandex.com.tr", "ya.ru"] },
    { category: "search", name: "duckduckgo", domains: ["duckduckgo.com"] },
    { category: "search", name: "yahoo", domains: ["search.yahoo.com"] },
    { category: "search", name: "zarebin", domains: ["zarebin.ir"] },
    { category: "search", name: "parsijoo", domains: ["parsijoo.ir"] },
    { category: "social", name: "instagram", domains: ["instagram.com"] },
    { category: "social", name: "telegram", domains: ["t.me", "telegram.org", "telegram.me"] },
    { category: "social", name: "whatsapp", domains: ["whatsapp.com", "wa.me"] },
    { category: "social", name: "x", domains: ["x.com", "twitter.com", "t.co"] },
    { category: "social", name: "aparat", domains: ["aparat.com"] },
    { category: "social", name: "eitaa", domains: ["eitaa.com"] },
    { category: "social", name: "rubika", domains: ["rubika.ir"] },
    { category: "social", name: "bale", domains: ["bale.ai"] },
    { category: "social", name: "facebook", domains: ["facebook.com", "fb.com", "fb.me"] },
    { category: "social", name: "youtube", domains: ["youtube.com", "youtu.be"] },
    { category: "social", name: "linkedin", domains: ["linkedin.com", "lnkd.in"] },
    { category: "marketplace", name: "torob", domains: ["torob.com", "torob.ir"] },
    { category: "marketplace", name: "emalls", domains: ["emalls.ir"] },
    { category: "marketplace", name: "digikala", domains: ["digikala.com"] },
    { category: "marketplace", name: "basalam", domains: ["basalam.com"] },
    { category: "marketplace", name: "divar", domains: ["divar.ir"] },
    { category: "marketplace", name: "snappshop", domains: ["snappshop.ir"] },
];

/** Webmail hosts: a click from an inbox is an email campaign even when the link had no UTM. */
const WEBMAIL_HOSTS = ["mail.google.com", "outlook.live.com", "outlook.office.com", "mail.yahoo.com", "mail.yandex.ru"];

/** Android apps that open links with an `android-app://<package>` referrer. */
const ANDROID_APPS: Record<string, { category: SourceCategory; name: string }> = {
    "org.telegram.messenger": { category: "social", name: "telegram" },
    "org.telegram.plus": { category: "social", name: "telegram" },
    "com.instagram.android": { category: "social", name: "instagram" },
    "com.whatsapp": { category: "social", name: "whatsapp" },
    "com.twitter.android": { category: "social", name: "x" },
    "com.aparat": { category: "social", name: "aparat" },
    "ir.eitaa.messenger": { category: "social", name: "eitaa" },
    "ir.resaneh1.iptv": { category: "social", name: "rubika" },
    "com.google.android.gm": { category: "campaign", name: "email" },
    "com.google.android.googlequicksearchbox": { category: "search", name: "google" },
};

/** Ad click ids → where the click came from, when the link carried no UTM. */
const CLICK_IDS: Array<[param: string, category: SourceCategory, name: string]> = [
    ["gclid", "search", "google"],
    ["gbraid", "search", "google"],
    ["wbraid", "search", "google"],
    ["msclkid", "search", "bing"],
    ["yclid", "search", "yandex"],
    ["igshid", "social", "instagram"],
    ["fbclid", "social", "facebook"],
    ["twclid", "social", "x"],
];

const EMAIL_MEDIA = new Set(["email", "e-mail", "newsletter", "mail"]);
const SMS_MEDIA = new Set(["sms", "text", "text-message"]);

const hostMatches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** `google.com`, `www.google.co.uk`, `google.com.tr`, … but not `googleusercontent.com` or `mail.google.com`. */
function matchesGoogle(host: string): boolean {
    return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) && !host.startsWith("mail.");
}

/** Lowercase, `www.`-less host of a URL, or `null` when it does not parse. */
export function referrerHost(referrer: string | null | undefined): string | null {
    if (!referrer) return null;
    try {
        const url = new URL(referrer);
        if (url.protocol === "android-app:") return null;
        return url.hostname.toLowerCase().replace(/^www\./, "") || null;
    } catch {
        return null;
    }
}

/** A known site (search / social / marketplace) by host, or `null`. */
function knownSite(host: string): { category: SourceCategory; name: string } | null {
    if (matchesGoogle(host)) return { category: "search", name: "google" };
    for (const site of KNOWN_SITES) {
        if (site.domains.some((domain) => hostMatches(host, domain))) return { category: site.category, name: site.name };
    }
    return null;
}

/** A known site by a free-text name (`utm_source=Instagram`, `utm_source=torob.com`), or `null`. */
function knownByName(value: string): { category: SourceCategory; name: string } | null {
    const name = value.toLowerCase().trim();
    if (name === "google") return { category: "search", name };
    const host =
        name
            .replace(/^https?:\/\//, "")
            .replace(/^www\./, "")
            .split("/")[0] ?? "";
    const byHost = knownSite(host);
    if (byHost) return byHost;
    return KNOWN_SITES.find((site) => site.name === name) ?? null;
}

/** A short, safe source name: lowercase, `[a-z0-9.-_]`, ≤ 64 chars. */
function cleanName(value: string): string | null {
    const cleaned = value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64);
    return cleaned || null;
}

function cleanCampaign(value: string | null): string | null {
    const trimmed = value?.trim().slice(0, 100) ?? "";
    return trimmed || null;
}

/**
 * Classify where a visit came from.
 *
 * 1. UTM: an email / SMS medium is a `campaign`; a `utm_source` naming a known site takes that
 *    site's category; any other tagged link is a `campaign` named after its source.
 * 2. Ad click ids (`gclid`, `igshid`, …).
 * 3. Referrer: the shop itself → direct; known search / social / marketplace hosts; webmail →
 *    email campaign; `android-app://` packages (Telegram, Instagram, Gmail, …); any other host →
 *    `referral` named by its host.
 * 4. Nothing → direct.
 */
export function classifyTrafficSource(input: SourceInput): TrafficSource {
    const params = new URLSearchParams(input.search ?? "");
    const campaign = cleanCampaign(params.get("utm_campaign"));
    const utmSource = params.get("utm_source")?.trim() ?? "";
    const utmMedium = params.get("utm_medium")?.trim().toLowerCase() ?? "";

    if (utmSource || utmMedium) {
        if (EMAIL_MEDIA.has(utmMedium)) return { source: "campaign", sourceName: "email", campaign };
        if (SMS_MEDIA.has(utmMedium)) return { source: "campaign", sourceName: "sms", campaign };
        const known = utmSource ? knownByName(utmSource) : null;
        if (known) return { source: known.category, sourceName: known.name, campaign };
        return { source: "campaign", sourceName: cleanName(utmSource || utmMedium), campaign };
    }

    for (const [param, category, name] of CLICK_IDS) {
        if (params.has(param)) return { source: category, sourceName: name, campaign };
    }

    const referrer = input.referrer?.trim() ?? "";
    if (referrer.startsWith("android-app://")) {
        const pkg = referrer.slice("android-app://".length).split("/")[0]?.toLowerCase() ?? "";
        const app = ANDROID_APPS[pkg];
        if (app) return { source: app.category, sourceName: app.name, campaign };
        return { source: "referral", sourceName: cleanName(pkg), campaign };
    }

    const host = referrerHost(referrer);
    const shopHost =
        input.shopHost
            ?.toLowerCase()
            .split(":")[0]
            ?.replace(/^www\./, "") ?? null;
    if (!host || host === shopHost) return { source: "direct", sourceName: null, campaign };
    if (WEBMAIL_HOSTS.some((mail) => hostMatches(host, mail))) return { source: "campaign", sourceName: "email", campaign };
    const known = knownSite(host);
    if (known) return { source: known.category, sourceName: known.name, campaign };
    return { source: "referral", sourceName: cleanName(host), campaign };
}
