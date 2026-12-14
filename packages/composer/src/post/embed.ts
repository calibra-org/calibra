import { EMBED_PROVIDERS, type EmbedProvider, isOneOf } from "./model";

/**
 * Video embeds (Aparat, YouTube). A post stores only `{provider, id}`: the player URL is built here
 * from a fixed template, so no merchant-typed URL ever reaches an `iframe`. YouTube plays from the
 * privacy-enhanced `youtube-nocookie.com` host.
 */

/** The id shape each provider uses. */
export const EMBED_ID_PATTERNS: Readonly<Record<EmbedProvider, RegExp>> = {
    aparat: /^[A-Za-z0-9]{3,32}$/,
    youtube: /^[A-Za-z0-9_-]{11}$/,
};

/** Whether `id` is a well-formed video id of `provider`. */
export function isEmbedId(provider: EmbedProvider, id: string): boolean {
    return EMBED_ID_PATTERNS[provider].test(id);
}

export function isEmbedProvider(value: unknown): value is EmbedProvider {
    return isOneOf(EMBED_PROVIDERS, value);
}

export interface EmbedTarget {
    provider: EmbedProvider;
    id: string;
    /** YouTube start offset in seconds (`?t=` / `&start=`), when the URL carries one. */
    start?: number;
}

const YOUTUBE_HOSTS = new Set([
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
]);
const APARAT_HOSTS = new Set(["aparat.com", "www.aparat.com"]);

/** The longest YouTube start offset a post stores, in seconds (99:59:59). */
export const EMBED_START_MAX = 359_999;

/**
 * The stored start offset: a whole number of seconds in `1..EMBED_START_MAX`, YouTube only; `null`
 * for anything else (no start, or one the validator refuses).
 */
export function embedStart(provider: EmbedProvider, value: unknown): number | null {
    if (provider !== "youtube" || typeof value !== "number" || !Number.isInteger(value)) return null;
    return value > 0 && value <= EMBED_START_MAX ? value : null;
}

/**
 * `90`, `90s`, `1m30s`, `1h2m3s` → seconds; anything else, or past {@link EMBED_START_MAX}, →
 * `undefined` (so a parsed address always passes the validator).
 */
function readStart(value: string | null): number | undefined {
    if (!value) return undefined;
    let seconds: number;
    if (/^\d{1,6}$/.test(value)) {
        seconds = Number(value);
    } else {
        const match = /^(?:(\d{1,2})h)?(?:(\d{1,3})m)?(?:(\d{1,5})s)?$/.exec(value);
        if (!match || (!match[1] && !match[2] && !match[3])) return undefined;
        seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
    }
    return seconds > 0 && seconds <= EMBED_START_MAX ? seconds : undefined;
}

function youtube(id: string | undefined | null, url: URL): EmbedTarget | null {
    if (!id || !isEmbedId("youtube", id)) return null;
    const start = readStart(url.searchParams.get("t") ?? url.searchParams.get("start"));
    return start ? { provider: "youtube", id, start } : { provider: "youtube", id };
}

/**
 * Reads a pasted video address: Aparat `aparat.com/v/{hash}` (and its embed path), YouTube
 * `youtube.com/watch?v=`, `youtu.be/{id}`, `/shorts/{id}`, `/embed/{id}`, `/live/{id}`. The scheme may
 * be left out. `null` for anything else, including a well-known host with a malformed id.
 */
export function parseEmbedUrl(input: string): EmbedTarget | null {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (trimmed === "" || trimmed.length > 2048 || /\s/.test(trimmed)) return null;
    let url: URL;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);

    if (APARAT_HOSTS.has(host)) {
        if (parts[0] === "v" && parts.length >= 2) return aparat(parts[1]);
        const hashAt = parts.indexOf("videohash");
        if (parts[0] === "video" && hashAt >= 0) return aparat(parts[hashAt + 1]);
        return null;
    }
    if (host === "youtu.be") return youtube(parts[0], url);
    if (YOUTUBE_HOSTS.has(host)) {
        if (parts[0] === "watch" && parts.length === 1) return youtube(url.searchParams.get("v"), url);
        if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts.length === 2)
            return youtube(parts[1], url);
        return null;
    }
    return null;
}

function aparat(id: string | undefined): EmbedTarget | null {
    return id && isEmbedId("aparat", id) ? { provider: "aparat", id } : null;
}

/**
 * The player URL of a stored embed (the only `iframe` source a post ever renders). `autoplay` asks
 * the provider to start playing on load: set it when the frame replaces a play button the shopper
 * just pressed, so one press plays the video.
 */
export function embedSrc(provider: EmbedProvider, id: string, start?: number, autoplay = false): string {
    const safeId = encodeURIComponent(id);
    if (provider === "aparat") {
        const frame = `https://www.aparat.com/video/video/embed/videohash/${safeId}/vt/frame`;
        return autoplay ? `${frame}?autoplay=true` : frame;
    }
    const query = new URLSearchParams();
    if (autoplay) query.set("autoplay", "1");
    if (start && start > 0) query.set("start", String(Math.floor(start)));
    const search = query.toString();
    return `https://www.youtube-nocookie.com/embed/${safeId}${search ? `?${search}` : ""}`;
}

/** The public page of a stored embed (the storefront's link card, the editor's «open» action). */
export function embedPageUrl(provider: EmbedProvider, id: string): string {
    const safeId = encodeURIComponent(id);
    return provider === "aparat" ? `https://www.aparat.com/v/${safeId}` : `https://www.youtube.com/watch?v=${safeId}`;
}

/**
 * A poster image for the editor's facade: YouTube's fixed thumbnail URL; `null` for Aparat (no
 * stable thumbnail URL without its API). The storefront never loads it (its facade is a styled box).
 */
export function embedThumb(provider: EmbedProvider, id: string): string | null {
    return provider === "youtube" ? `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : null;
}
