import {
    formatBytes,
    formatCount,
    formatDateTime,
    formatNumber,
    formatRelativeTime,
    localizeDigits,
    percentSign,
} from "#/lib/format";

/**
 * Number formatting for the monitoring surfaces: ratios, durations, rates, byte pairs, image refs.
 * The one place these figures are shaped. The Infrastructure page is English-only, so there they
 * always print Latin digits and English units; the shop page's Usage and Speed tabs reuse the same
 * helpers under the console's locale (Persian digits and the Arabic-script percent sign under `fa`).
 * Components on the Infrastructure page take them bound to the locale through `useInfraFormat()`.
 */

const DASH = "—";

function isFiniteNumber(n: number | null | undefined): n is number {
    return n !== null && n !== undefined && Number.isFinite(n);
}

/** `0.423` → `42%` / `۴۲٪`. `digits` decimals for small values (cache hit ratio, error rate). */
export function formatPercent(ratio: number | null | undefined, locale: string, digits = 0): string {
    if (!isFiniteNumber(ratio)) return DASH;
    const value = (ratio * 100).toFixed(digits);
    if (locale !== "fa") return `${value}%`;
    return `${localizeDigits(value, locale).replace(".", "٫")}${percentSign(locale)}`;
}

/** A decimal with up to `digits` fraction digits, localized. */
export function formatDecimal(n: number | null | undefined, locale: string, digits = 1): string {
    if (!isFiniteNumber(n)) return DASH;
    return new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", { maximumFractionDigits: digits }).format(n);
}

const UNITS = {
    en: { d: "d", h: "h", m: "m", s: "s", sep: " " },
    fa: { d: " روز", h: " ساعت", m: " دقیقه", s: " ثانیه", sep: " و " },
} as const;

/**
 * Coarse duration: the `parts` largest non-zero units (`3d 4h`, `2h 36m`, `45s`; Persian words
 * under `fa`). One part for the tightest cells (`2h`).
 */
export function formatDuration(seconds: number | null | undefined, locale: string, parts = 2): string {
    if (!isFiniteNumber(seconds)) return DASH;
    const u = UNITS[locale === "fa" ? "fa" : "en"];
    const total = Math.max(0, Math.round(seconds));
    const units: Array<[number, string]> = [
        [Math.floor(total / 86_400), u.d],
        [Math.floor((total % 86_400) / 3600), u.h],
        [Math.floor((total % 3600) / 60), u.m],
        [total % 60, u.s],
    ];
    const first = units.findIndex(([v]) => v > 0);
    if (first === -1) return `${formatNumber(0, locale)}${u.s}`;
    return units
        .slice(first, first + parts)
        .filter(([v]) => v > 0)
        .map(([v, unit]) => `${formatNumber(v, locale)}${unit}`)
        .join(u.sep);
}

/** Milliseconds as `120 ms` / `1.2 s`, localized digits. */
export function formatMs(ms: number | null | undefined, locale: string): string {
    if (!isFiniteNumber(ms)) return DASH;
    if (ms >= 1000) return `${formatDecimal(ms / 1000, locale, 1)} s`;
    return `${formatDecimal(ms, locale, 0)} ms`;
}

/** Seconds between an ISO timestamp and `now` (never negative). */
export function secondsSince(iso: string, now: number): number {
    return Math.max(0, (now - Date.parse(iso)) / 1000);
}

/** A parsed container image reference, ready to show as `name:tag` with the digest one copy away. */
export interface ImageRef {
    /** Last path segment (`redis`, `raayti-api`), or null for a digest-only (untagged, local) image. */
    name: string | null;
    /** The full repository (`registry.example.com/raayti/api`), for the tooltip. */
    repository: string | null;
    /** The tag, shortened to 12 characters when it is a long hash. */
    tag: string | null;
    /** `sha256:…` when the container runs an image by digest. */
    digest: string | null;
    /** Everything, for the tooltip and the copy button. */
    full: string;
}

const HEX = /^[0-9a-f]{32,}$/i;

/**
 * The API splits `registry/repo:tag@sha256:…` at the last colon, so a digest-only image (a local
 * build compose never tagged) arrives as image `sha256` + tag `<64 hex>`. That is a digest, not a
 * name and a tag; show it as one.
 */
export function parseImage(image: string, tag: string | null): ImageRef {
    if (image === "sha256" && tag && HEX.test(tag)) {
        const digest = `sha256:${tag}`;
        return { name: null, repository: null, tag: null, digest, full: digest };
    }
    const name = image.split("/").pop() || image;
    const shownTag = tag && HEX.test(tag) ? tag.slice(0, 12) : tag;
    return { name, repository: image, tag: shownTag, digest: null, full: tag ? `${image}:${tag}` : image };
}

/** `sha256:e147c78a1657` — the algorithm and the first 12 hex digits, as Docker shows image ids. */
export function shortDigest(digest: string): string {
    const [algo, hash] = digest.includes(":") ? digest.split(":", 2) : ["sha256", digest];
    return `${algo}:${(hash ?? "").slice(0, 12)}`;
}

/** Severity of a used / limit ratio for meters (memory, disks): 80% warns, 90% is critical. */
export function ratioLevel(ratio: number | null | undefined): "ok" | "warning" | "critical" | "unknown" {
    if (!isFiniteNumber(ratio)) return "unknown";
    if (ratio >= 0.9) return "critical";
    if (ratio >= 0.8) return "warning";
    return "ok";
}

/**
 * Every formatter above (and the console's byte / number / date ones) bound to one locale, so a
 * tab writes `f.bytes(x)` instead of threading `locale` through every call. Null-safe: a missing
 * figure prints `—`.
 */
export function infraFormatters(locale: string) {
    return {
        locale,
        percent: (ratio: number | null | undefined, digits = 0) => formatPercent(ratio, locale, digits),
        decimal: (n: number | null | undefined, digits = 1) => formatDecimal(n, locale, digits),
        duration: (seconds: number | null | undefined, parts = 2) => formatDuration(seconds, locale, parts),
        ms: (ms: number | null | undefined) => formatMs(ms, locale),
        bytes: (bytes: number | null | undefined) => (isFiniteNumber(bytes) ? formatBytes(bytes, locale) : DASH),
        /** `67 MB / 4.1 GB`, or just the used side when there is no limit. */
        bytesOf: (used: number | null | undefined, limit: number | null | undefined) => {
            if (!isFiniteNumber(used)) return DASH;
            return isFiniteNumber(limit) && limit > 0
                ? `${formatBytes(used, locale)} / ${formatBytes(limit, locale)}`
                : formatBytes(used, locale);
        },
        number: (n: number | null | undefined) => (isFiniteNumber(n) ? formatNumber(n, locale) : DASH),
        count: (n: number | null | undefined) => (isFiniteNumber(n) ? formatCount(n, locale) : DASH),
        dateTime: (iso: string | null | undefined) => formatDateTime(iso, locale),
        relative: (iso: string | null | undefined, now?: number) =>
            formatRelativeTime(iso, locale, now === undefined ? undefined : new Date(now)),
        /** `45s ago`, `4m ago`, `2h 10m ago`: compact age for heartbeats and last runs. */
        ago: (iso: string | null | undefined, now: number) =>
            iso ? `${formatDuration(secondsSince(iso, now), locale, 2)} ago` : DASH,
    };
}

export type InfraFormatters = ReturnType<typeof infraFormatters>;
