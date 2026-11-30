/**
 * The merchandising placement registry — every named slot a shop can fill with its own banners.
 * A placement is code, not data: adding one is a new entry here (plus the storefront section that
 * renders it); no migration, no admin change (the admin lists placements from
 * `GET /admin/banner-placements`). `banners.placement` stores the key.
 *
 * Sizes are the recommended artwork in pixels; their ratio is the box the storefront renders
 * (artwork is cropped to it with `object-fit: cover`), and the admin previews at the same ratio.
 * Desktop artwork is required; mobile artwork is optional and shown below the storefront's mobile
 * breakpoint (a taller ratio, like the reference marketplace's phone hero).
 */

export type PlacementLayout = "carousel" | "grid";

export interface ArtworkSize {
    width: number;
    height: number;
}

export interface PlacementDefinition {
    key: string;
    layout: PlacementLayout;
    /** Most banners the placement holds (all of them, live or not). */
    maxBanners: number;
    desktop: ArtworkSize;
    mobile: ArtworkSize;
}

export const PLACEMENTS = [
    {
        key: "home_hero",
        layout: "carousel",
        maxBanners: 10,
        desktop: { width: 1800, height: 500 },
        mobile: { width: 1200, height: 600 },
    },
    {
        key: "home_promo",
        layout: "grid",
        maxBanners: 4,
        desktop: { width: 900, height: 450 },
        mobile: { width: 900, height: 450 },
    },
    {
        key: "home_duo_1",
        layout: "grid",
        maxBanners: 2,
        desktop: { width: 1200, height: 400 },
        mobile: { width: 1200, height: 600 },
    },
    {
        key: "home_duo_2",
        layout: "grid",
        maxBanners: 2,
        desktop: { width: 1200, height: 400 },
        mobile: { width: 1200, height: 600 },
    },
] as const satisfies readonly PlacementDefinition[];

export type PlacementKey = (typeof PLACEMENTS)[number]["key"];

export const PLACEMENT_KEYS: readonly PlacementKey[] = PLACEMENTS.map((placement) => placement.key);

export function isPlacementKey(value: unknown): value is PlacementKey {
    return typeof value === "string" && (PLACEMENT_KEYS as readonly string[]).includes(value);
}

export function placementFor(key: PlacementKey): PlacementDefinition {
    return PLACEMENTS.find((placement) => placement.key === key)!;
}

/** Locales a banner carries copy for. */
export const BANNER_LOCALES = ["fa", "en"] as const;

/**
 * Where a banner stands right now, for the admin list:
 * `missing_image` (its desktop artwork was deleted) → `inactive` (switched off) → `scheduled`
 * (window not open yet) → `expired` (window closed) → `live`.
 */
export type BannerStatus = "live" | "scheduled" | "expired" | "inactive" | "missing_image";

export interface BannerStatusInput {
    isActive: boolean;
    hasDesktopImage: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
}

export function bannerStatus(banner: BannerStatusInput, now: Date): BannerStatus {
    if (!banner.hasDesktopImage) return "missing_image";
    if (!banner.isActive) return "inactive";
    if (banner.startsAt !== null && banner.startsAt.getTime() > now.getTime()) return "scheduled";
    if (banner.endsAt !== null && banner.endsAt.getTime() <= now.getTime()) return "expired";
    return "live";
}

/**
 * A banner link: an internal path (`/category/phones?sort=newest`, never `//host` — that is
 * protocol-relative) or an absolute `http(s)` URL. Returns the trimmed link, or `null` when invalid.
 */
export function normalizeBannerLink(raw: string): string | null {
    const value = raw.trim();
    if (value.length === 0 || value.length > 2048 || /\s/.test(value)) return null;
    if (value.startsWith("/")) {
        if (value.startsWith("//") || value.startsWith("/\\")) return null;
        return value;
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname.length === 0) return null;
    return url.toString();
}
