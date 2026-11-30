import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { DateTime } from "luxon";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import Banner from "#models/banner";
import BannerTranslation from "#models/banner_translation";
import Media from "#models/media";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import {
    BANNER_LOCALES,
    PLACEMENTS,
    type PlacementDefinition,
    type PlacementKey,
    normalizeBannerLink,
    placementFor,
} from "#services/merchandising/placements";
import { currentTenantId, maybeTenantId } from "#services/tenant_context";
import BannerTransformer, { type StorefrontBannerEntry } from "#transformers/banner_transformer";

/**
 * Merchandising banners: the admin's reads and writes and the storefront's cached read. Every query
 * filters on the active tenant explicitly on top of RLS (like `#services/reorder_service`), so a
 * foreign id is a 404 even on a connection that bypasses RLS.
 */

/** Restricts a banner query to the active tenant and loads what the transformers read. */
function scoped(query: ModelQueryBuilderContract<typeof Banner>): ModelQueryBuilderContract<typeof Banner> {
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("banners.tenant_id", String(tenantId));
    return query.preload("translations").preload("desktopMedia").preload("mobileMedia");
}

export async function findBanner(id: number): Promise<Banner | null> {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return scoped(Banner.query().where("id", id)).first();
}

/** One placement's banners in display order. */
export async function listBanners(placement: PlacementKey): Promise<Banner[]> {
    return scoped(Banner.query().where("placement", placement)).orderBy("position", "asc").orderBy("id", "asc");
}

/** How many banners each placement holds (capacity checks + the placements overview). */
export async function placementCounts(): Promise<Map<string, Banner[]>> {
    const rows = await scoped(Banner.query()).orderBy("position", "asc").orderBy("id", "asc");
    const byPlacement = new Map<string, Banner[]>();
    for (const row of rows) byPlacement.set(row.placement, [...(byPlacement.get(row.placement) ?? []), row]);
    return byPlacement;
}

/** The validated write payload (create or update). `undefined` = leave as is, `null` = clear. */
export interface BannerWrite {
    placement?: PlacementKey;
    desktop_media_id?: number;
    mobile_media_id?: number | null;
    is_active?: boolean;
    link_url?: string | null;
    starts_at?: string | null;
    ends_at?: string | null;
    translations?: Array<{
        locale: (typeof BANNER_LOCALES)[number];
        alt?: string;
        title?: string | null;
        subtitle?: string | null;
        cta_label?: string | null;
    }>;
}

function rule(ctx: HttpContext, key: string, fallback: string, field: string, data: Record<string, unknown> = {}): never {
    throw new BusinessRuleException(ctx.i18n.t(`messages.errors.banners.${key}`, data, fallback), `banner.${key}`, { field });
}

async function assertImage(ctx: HttpContext, id: number, field: string): Promise<void> {
    const query = Media.query().where("id", id);
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("tenant_id", String(tenantId));
    const media = await query.first();
    if (!media) rule(ctx, "media_not_found", "Image not found", field);
    if (!(media.mime ?? "").startsWith("image/")) rule(ctx, "media_not_image", "Only images can be used", field);
}

function parseTimestamp(ctx: HttpContext, value: string | null | undefined, field: string): DateTime | null | undefined {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    const parsed = DateTime.fromISO(value, { setZone: true });
    if (!parsed.isValid) rule(ctx, "invalid_timestamp", "Invalid timestamp", field);
    return parsed.toUTC();
}

function sameInstant(a: DateTime | null, b: DateTime | null): boolean {
    if (a === null || b === null) return a === b;
    return a.toMillis() === b.toMillis();
}

/** Empty copy is "no copy": the storefront renders artwork-only banners without an overlay. */
function optionalText(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
}

/** Refuses a create when the placement already holds its maximum number of banners. */
export async function assertCapacity(ctx: HttpContext, placement: PlacementDefinition): Promise<void> {
    const rows = (await placementCounts()).get(placement.key) ?? [];
    if (rows.length >= placement.maxBanners) {
        rule(ctx, "placement_full", "This placement is full", "placement", { max: placement.maxBanners });
    }
}

/**
 * Validates `payload` against the shop's data and applies it to `banner` (new or loaded), writing
 * the row and its translations. Returns whether anything changed — a PATCH that repeats the stored
 * values writes nothing, so the caller skips the audit row and the cache invalidation.
 */
export async function applyBannerWrite(ctx: HttpContext, banner: Banner, payload: BannerWrite): Promise<boolean> {
    if (payload.desktop_media_id !== undefined) await assertImage(ctx, payload.desktop_media_id, "desktop_media_id");
    if (payload.mobile_media_id !== undefined && payload.mobile_media_id !== null) {
        await assertImage(ctx, payload.mobile_media_id, "mobile_media_id");
    }

    let link: string | null | undefined;
    if (payload.link_url === undefined) link = undefined;
    else if (payload.link_url === null || payload.link_url.trim() === "") link = null;
    else {
        link = normalizeBannerLink(payload.link_url);
        if (link === null) rule(ctx, "invalid_link", "Invalid link", "link_url");
    }

    const startsAt = parseTimestamp(ctx, payload.starts_at, "starts_at");
    const endsAt = parseTimestamp(ctx, payload.ends_at, "ends_at");
    const nextStart = startsAt === undefined ? (banner.startsAt ?? null) : startsAt;
    const nextEnd = endsAt === undefined ? (banner.endsAt ?? null) : endsAt;
    if (nextStart !== null && nextEnd !== null && nextEnd.toMillis() <= nextStart.toMillis()) {
        rule(ctx, "invalid_window", "The end must be after the start", "ends_at");
    }

    const isNew = !banner.$isPersisted;
    if (isNew && payload.placement !== undefined) {
        banner.placement = payload.placement;
        const siblings = (await placementCounts()).get(payload.placement) ?? [];
        banner.position = siblings.reduce((max, row) => Math.max(max, row.position + 1), 0);
        banner.isActive = payload.is_active ?? true;
    }
    if (payload.desktop_media_id !== undefined) banner.desktopMediaId = payload.desktop_media_id;
    if (payload.mobile_media_id !== undefined) banner.mobileMediaId = payload.mobile_media_id;
    if (payload.is_active !== undefined) banner.isActive = payload.is_active;
    if (link !== undefined) banner.linkUrl = link;
    if (startsAt !== undefined && !sameInstant(banner.startsAt ?? null, startsAt)) banner.startsAt = startsAt;
    if (endsAt !== undefined && !sameInstant(banner.endsAt ?? null, endsAt)) banner.endsAt = endsAt;
    if (isNew) {
        banner.startsAt = banner.startsAt ?? null;
        banner.endsAt = banner.endsAt ?? null;
        banner.linkUrl = banner.linkUrl ?? null;
        banner.mobileMediaId = banner.mobileMediaId ?? null;
    }

    /** Lucid compares ids loosely (bigint vs number) — normalise so an echoed id is not "dirty". */
    for (const key of ["desktopMediaId", "mobileMediaId"] as const) {
        const original = banner.$original[key] as bigint | number | null | undefined;
        const next = banner[key];
        if (!isNew && original !== undefined && next !== null && original !== null && Number(original) === Number(next)) {
            banner[key] = original;
        }
    }

    let changed = isNew || banner.$isDirty;
    if (changed) await banner.save();

    for (const input of payload.translations ?? []) {
        const existing = (banner.translations ?? []).find((row) => row.locale === input.locale) ?? null;
        const row = existing ?? new BannerTranslation();
        if (!existing) {
            row.bannerId = banner.id;
            row.locale = input.locale;
            row.alt = "";
            row.title = null;
            row.subtitle = null;
            row.ctaLabel = null;
        }
        if (input.alt !== undefined) row.alt = input.alt.trim();
        const title = optionalText(input.title);
        const subtitle = optionalText(input.subtitle);
        const cta = optionalText(input.cta_label);
        if (title !== undefined) row.title = title;
        if (subtitle !== undefined) row.subtitle = subtitle;
        if (cta !== undefined) row.ctaLabel = cta;
        if (!existing || row.$isDirty) {
            await row.save();
            changed = true;
        }
    }
    return changed;
}

/** One placement as the storefront reads it. */
export interface StorefrontPlacement {
    key: string;
    layout: PlacementDefinition["layout"];
    desktop_aspect: { width: number; height: number };
    mobile_aspect: { width: number; height: number };
    banners: StorefrontBannerEntry["banner"][];
}

/** Whether a cached entry's window is open at `now` (`ends_at` exclusive). */
export function isWithinWindow(entry: Pick<StorefrontBannerEntry, "starts_at" | "ends_at">, now: Date): boolean {
    const t = now.getTime();
    if (entry.starts_at !== null && Date.parse(entry.starts_at) > t) return false;
    if (entry.ends_at !== null && Date.parse(entry.ends_at) <= t) return false;
    return true;
}

/**
 * Every placement with the banners live at `now`. The enabled banners (schedule included) are
 * cached per tenant + locale and busted by every admin write (`CacheTags.storefrontBanners`); the
 * schedule window is applied per request, so a cached entry never serves an expired banner or hides
 * one whose window just opened.
 */
export async function loadStorefrontPlacements(locale: string, now: Date): Promise<StorefrontPlacement[]> {
    const tenantId = currentTenantId();
    const entries = await cache.getOrSet({
        key: CacheKeys.storefront.banners(tenantId, locale),
        ttl: "10m",
        grace: "24h",
        tags: [CacheTags.storefrontBanners(tenantId)],
        factory: async () => {
            const rows = await scoped(Banner.query().where("is_active", true).whereNotNull("desktop_media_id"))
                .orderBy("position", "asc")
                .orderBy("id", "asc");
            return rows
                .map((row) => new BannerTransformer(row).forStorefront(locale))
                .filter((entry): entry is StorefrontBannerEntry => entry !== null);
        },
    });
    return PLACEMENTS.map((placement) => ({
        key: placement.key,
        layout: placement.layout,
        desktop_aspect: { ...placement.desktop },
        mobile_aspect: { ...placement.mobile },
        banners: entries
            .filter((entry) => entry.placement === placement.key && isWithinWindow(entry, now))
            .map((entry) => entry.banner),
    }));
}

export { placementFor };
