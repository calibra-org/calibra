import { asciiDigits } from "./contact";

/**
 * Social and messenger profiles a shop links to from its footer. The merchant types a handle
 * (`@volta_shop`) or pastes a profile URL; each network reads it into one canonical handle, and
 * the storefront builds the profile URL from that handle at render time, so nothing the merchant
 * typed ever becomes an `href` on its own.
 */
export const SOCIAL_NETWORKS = [
    "instagram",
    "telegram",
    "whatsapp",
    "aparat",
    "linkedin",
    "x",
    "bale",
    "eitaa",
    "rubika",
] as const;

export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

/** One profile in a `social_links` field. */
export interface SocialLink {
    network: SocialNetwork;
    /** The canonical handle (see each network's rule). */
    handle: string;
}

export function isSocialNetwork(value: unknown): value is SocialNetwork {
    return typeof value === "string" && (SOCIAL_NETWORKS as readonly string[]).includes(value);
}

interface NetworkRule {
    /** Hosts a pasted profile URL may come from (lower case, `www.` handled). */
    hosts: string[];
    /** Reads the handle out of a URL path + query on one of {@link NetworkRule.hosts}. */
    fromUrl(segments: string[], query: URLSearchParams): string | null;
    /** Reads a typed handle (after `@` is stripped). */
    fromHandle(value: string): string | null;
    /** The profile URL of a canonical handle. */
    url(handle: string): string;
}

/** A plain username rule: `pattern` on the first path segment or the typed handle. */
function username(pattern: RegExp, hosts: string[], url: (handle: string) => string, reserved: string[] = []): NetworkRule {
    const read = (value: string | undefined) => {
        if (!value || !pattern.test(value) || reserved.includes(value.toLowerCase())) return null;
        return value;
    };
    return {
        hosts,
        fromUrl: (segments) => read(segments[0]),
        fromHandle: read,
        url,
    };
}

/** A WhatsApp number as international digits (`989121234567`). */
function whatsappDigits(raw: string): string | null {
    let value = asciiDigits(raw).replace(/[\s\-().+]/g, "");
    if (value.startsWith("00")) value = value.slice(2);
    if (/^09\d{9}$/.test(value)) value = `98${value.slice(1)}`;
    if (/^9\d{9}$/.test(value)) value = `98${value}`;
    return /^[1-9]\d{7,14}$/.test(value) ? value : null;
}

const RULES: Record<SocialNetwork, NetworkRule> = {
    instagram: username(
        /^(?!.*\.\.)(?!\.)(?!.*\.$)[A-Za-z0-9._]{1,30}$/,
        ["instagram.com", "instagr.am"],
        (h) => `https://www.instagram.com/${h}/`,
        ["p", "reel", "reels", "explore", "stories", "accounts", "direct"],
    ),
    telegram: username(/^[A-Za-z][A-Za-z0-9_]{3,31}$/, ["t.me", "telegram.me"], (h) => `https://t.me/${h}`, [
        "joinchat",
        "share",
        "s",
    ]),
    whatsapp: {
        hosts: ["wa.me", "api.whatsapp.com", "whatsapp.com"],
        fromUrl: (segments, query) => {
            if (segments[0] === "send") return whatsappDigits(query.get("phone") ?? "");
            return segments[0] ? whatsappDigits(segments[0]) : null;
        },
        fromHandle: whatsappDigits,
        url: (h) => `https://wa.me/${h}`,
    },
    aparat: username(/^[A-Za-z0-9_.-]{2,40}$/, ["aparat.com"], (h) => `https://www.aparat.com/${h}`, ["v", "result", "playlist"]),
    linkedin: {
        hosts: ["linkedin.com"],
        fromUrl: (segments) => {
            const [kind, slug] = segments;
            if ((kind === "company" || kind === "in" || kind === "school") && slug && /^[A-Za-z0-9_-]{2,100}$/.test(slug)) {
                return `${kind}/${slug}`;
            }
            return null;
        },
        fromHandle: (value) => {
            const parts = value.split("/");
            if (parts.length === 2) return RULES.linkedin.fromUrl(parts, new URLSearchParams());
            return /^[A-Za-z0-9_-]{2,100}$/.test(value) ? `company/${value}` : null;
        },
        url: (h) => `https://www.linkedin.com/${h}/`,
    },
    x: username(/^[A-Za-z0-9_]{1,15}$/, ["x.com", "twitter.com"], (h) => `https://x.com/${h}`, [
        "home",
        "i",
        "intent",
        "share",
        "search",
    ]),
    bale: username(/^[A-Za-z][A-Za-z0-9_]{3,31}$/, ["ble.ir", "bale.ai"], (h) => `https://ble.ir/${h}`, ["join"]),
    eitaa: username(/^[A-Za-z][A-Za-z0-9_]{2,31}$/, ["eitaa.com", "eitaa.ir"], (h) => `https://eitaa.com/${h}`, ["joinchat"]),
    rubika: username(/^[A-Za-z][A-Za-z0-9_]{2,31}$/, ["rubika.ir"], (h) => `https://rubika.ir/${h}`, ["joing", "join"]),
};

/** Longest raw input looked at. */
const MAX_SOCIAL_INPUT = 300;

/**
 * Reads what a merchant typed or pasted for `network` into its canonical handle, or `null` when it
 * is not a valid profile of that network (another site's URL, a post link, bad characters).
 */
export function normalizeSocial(network: SocialNetwork, raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_SOCIAL_INPUT) return null;
    const rule = RULES[network];
    const leadingHost = value
        .split(/[/?#]/, 1)[0]!
        .toLowerCase()
        .replace(/^www\./, "")
        .replace(/^m\./, "");
    const looksLikeUrl = /^[a-z][a-z0-9+.-]*:/i.test(value) || rule.hosts.includes(leadingHost);
    if (looksLikeUrl) {
        let url: URL;
        try {
            url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
        } catch {
            return null;
        }
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        if (url.username || url.password || url.port) return null;
        const host = url.hostname
            .toLowerCase()
            .replace(/^www\./, "")
            .replace(/^m\./, "");
        if (!rule.hosts.includes(host)) return null;
        const segments = url.pathname.split("/").filter((segment) => segment !== "");
        return rule.fromUrl(segments.map(safeDecode), url.searchParams);
    }
    return rule.fromHandle(value.replace(/^@/, ""));
}

function safeDecode(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

/** The profile URL a canonical handle opens (always `https`, built from a fixed template per network). */
export function socialUrl(link: SocialLink): string {
    return RULES[link.network].url(link.handle);
}
