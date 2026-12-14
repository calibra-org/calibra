import { EMBED_PROVIDERS, type EmbedProvider } from "./post-model";

/**
 * Video addresses for the post's embed block (Aparat, YouTube), mirrored by hand from
 * `@raayti/composer/post` (`packages/composer/src/post/embed.ts`), which the admin does not depend
 * on yet. `embed-url.test.ts` runs the committed `post-schema.fixture.json` cases (`embedCases`,
 * `embedIdPatterns`) through this copy, so a change on either side fails a test. A post stores only
 * `{provider, id, start?}`; the editor never loads a player (no iframe), only YouTube's fixed
 * thumbnail as the facade.
 */

/** The id shape each provider uses. */
export const EMBED_ID_PATTERNS: Readonly<Record<EmbedProvider, RegExp>> = {
    aparat: /^[A-Za-z0-9]{3,32}$/,
    youtube: /^[A-Za-z0-9_-]{11}$/,
};

/** The longest YouTube start offset a post stores, in seconds (99:59:59). */
export const EMBED_START_MAX = 359_999;

/** Whether `id` is a well-formed video id of `provider`. */
export function isEmbedId(provider: EmbedProvider, id: string): boolean {
    return EMBED_ID_PATTERNS[provider].test(id);
}

export function isEmbedProvider(value: unknown): value is EmbedProvider {
    return typeof value === "string" && (EMBED_PROVIDERS as readonly string[]).includes(value);
}

export interface EmbedTarget {
    provider: EmbedProvider;
    id: string;
    /** YouTube start offset in seconds (`?t=` / `&start=`), when the address carries one. */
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

/** `90`, `90s`, `1m30s`, `1h2m3s` → seconds; anything else, or past {@link EMBED_START_MAX}, → `undefined`. */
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

function aparat(id: string | undefined): EmbedTarget | null {
    return id && isEmbedId("aparat", id) ? { provider: "aparat", id } : null;
}

/**
 * Reads a pasted video address: Aparat `aparat.com/v/{hash}` (and its embed path), YouTube
 * `youtube.com/watch?v=`, `youtu.be/{id}`, `/shorts/{id}`, `/embed/{id}`, `/live/{id}`. The scheme may
 * be left out. `null` for anything else, including a known host with a malformed id.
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
        if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts.length === 2) {
            return youtube(parts[1], url);
        }
        return null;
    }
    return null;
}

/** The public page of a stored embed (the editor's «open» action). */
export function embedPageUrl(provider: EmbedProvider, id: string): string {
    const safeId = encodeURIComponent(id);
    return provider === "aparat" ? `https://www.aparat.com/v/${safeId}` : `https://www.youtube.com/watch?v=${safeId}`;
}

/** YouTube's fixed thumbnail for the editor's facade; `null` for Aparat (no stable thumbnail without its API). */
export function embedThumb(provider: EmbedProvider, id: string): string | null {
    return provider === "youtube" ? `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : null;
}

/** The stored start offset: a whole number of seconds within range, YouTube only; anything else is none. */
export function embedStart(provider: EmbedProvider, value: unknown): number | null {
    if (provider !== "youtube" || typeof value !== "number" || !Number.isInteger(value)) return null;
    return value > 0 && value <= EMBED_START_MAX ? value : null;
}

/** `90` → `"1:30"`, `3723` → `"1:02:03"` (Latin digits: it is typed and read as a time code). */
export function formatEmbedStart(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * A typed start time: `1:30`, `1:02:03`, `90` (seconds; Persian digits too) → seconds; `""` → `null`
 * (no start); anything else, or past {@link EMBED_START_MAX}, → `undefined` (invalid).
 */
export function parseEmbedStart(input: string): number | null | undefined {
    const text = input.trim().replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
    if (text === "") return null;
    const parts = text.split(":");
    if (parts.length > 3 || parts.some((part) => !/^\d{1,6}$/.test(part))) return undefined;
    if (parts.length > 1 && parts.slice(1).some((part) => part.length !== 2 || Number(part) > 59)) return undefined;
    const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
    if (seconds === 0) return null;
    return seconds <= EMBED_START_MAX ? seconds : undefined;
}

/**
 * The stored attributes an embed node stands for, or `null` when it holds no valid video (a
 * broken copy): `start` only for YouTube and above zero, `caption` only when there is one.
 */
export function readEmbedAttrs(attrs: Record<string, unknown>): {
    provider: EmbedProvider;
    id: string;
    caption?: string;
    start?: number;
} | null {
    const { provider, id } = attrs;
    if (!isEmbedProvider(provider) || typeof id !== "string" || !isEmbedId(provider, id)) return null;
    const caption = typeof attrs.caption === "string" && attrs.caption.trim() !== "" ? attrs.caption : undefined;
    const start = embedStart(provider, attrs.start) ?? undefined;
    return { provider, id, ...(caption === undefined ? {} : { caption }), ...(start === undefined ? {} : { start }) };
}
