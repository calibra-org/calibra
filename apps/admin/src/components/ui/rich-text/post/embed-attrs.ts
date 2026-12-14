import { EMBED_START_MAX, type EmbedProvider, embedStart, isEmbedId, isEmbedProvider } from "@raayti/composer/post";

/**
 * The embed block's editor glue on top of `@raayti/composer/post` (which owns the providers, the id
 * patterns, address parsing and the stored start rule): the typed start time of the node view and
 * the editor → stored read of a node's attributes. A post stores only `{provider, id, start?}`; the
 * editor never loads a player (no iframe), only YouTube's fixed thumbnail as the facade.
 */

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
 * broken copy): `start` only when the composer's `embedStart` keeps it, `caption` only when there
 * is one.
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
