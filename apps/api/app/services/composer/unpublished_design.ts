import { defaultDesign } from "@raayti/composer";
import type { DesignDocument, SectionInstance, Slide, TemplateManifest } from "@raayti/composer";
import { LINK_VERSION } from "@raayti/links";

import { themeFromBranding } from "#services/composer/theme_projection";
import type { SeededBanner } from "#services/samples/sample_seeder";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The home of a shop that was seeded with the small pack: these of the template's default sections, in this
 * order. The full default home would repeat its eight products in six half-empty rails. A shop copied
 * from a full sample shop shows the whole default home, as the sign-up's preview does
 * (`apps/marketing/src/mocks/signup-preview`).
 */
const SAMPLE_HOME_SECTIONS = [
    "d_hero",
    "d_promo_strip",
    "d_shortcuts",
    "d_promo_tiles",
    "d_newest_rail",
    "d_pair_upper",
    "d_recently_viewed",
] as const;
/** Which of them shows which banners. */
const SECTION_SLOTS: Record<string, SeededBanner["slot"]> = { d_hero: "hero", d_promo_tiles: "tile", d_pair_upper: "pair" };
const BANNER_CTA = "مشاهده و خرید";

/** The seeded banners the shop still has, as slides by slot. */
async function sampleSlides(): Promise<Record<SeededBanner["slot"], Slide[]>> {
    const rows = (await currentTrx()
        .from("sample_records as r")
        .join("media as m", "m.id", "r.entity_id")
        .where("r.tenant_id", String(currentTenantId()))
        .where("r.entity_kind", "media")
        .whereRaw("m.attributes->'sample_banner' is not null")
        .orderBy("m.id", "asc")
        .select("m.id", currentTrx().raw("m.attributes->'sample_banner' as banner"))) as Array<{
        id: string | number;
        banner: SeededBanner;
    }>;
    const slides: Record<SeededBanner["slot"], Slide[]> = { hero: [], tile: [], pair: [] };
    for (const [index, { id, banner }] of rows.entries()) {
        const slide: Slide = {
            id: `d_banner_${index + 1}`,
            image: { media_id: Number(id) },
            link:
                banner.category_id === null
                    ? { v: LINK_VERSION, kind: "page", key: "products" }
                    : { v: LINK_VERSION, kind: "category", id: banner.category_id },
            alt: { fa: banner.title },
            title: { fa: banner.title },
        };
        if (banner.phone_id !== null) slide.mobile_image = { media_id: banner.phone_id };
        if (banner.subtitle) slide.subtitle = { fa: banner.subtitle };
        if (banner.slot !== "tile") slide.cta = { fa: banner.cta || BANNER_CTA };
        slides[banner.slot].push(slide);
    }
    return slides;
}

/** Whether the current shop still has a product marked as a sample (`docs/samples.md`). */
export async function showsSamples(): Promise<boolean> {
    const row = await currentTrx()
        .from("sample_records as r")
        .join("products as p", "p.id", "r.entity_id")
        .where("r.tenant_id", String(currentTenantId()))
        .where("r.entity_kind", "product")
        .whereNull("p.deleted_at")
        .select("r.id")
        .first();
    return row !== null && row !== undefined;
}

/** Whether the samples came from a full sample shop rather than the small pack. */
async function hasFullShop(): Promise<boolean> {
    const row = await currentTrx()
        .from("tenants")
        .where("id", String(currentTenantId()))
        .whereRaw("attributes->'samples'->>'shop' IS NOT NULL")
        .select("id")
        .first();
    return row !== null && row !== undefined;
}

/**
 * What a shop that never published a design renders, and what its first draft starts from: the
 * template's default composition, with the samples' banners while the sample products are in. It is
 * computed, never stored, so it does not count as the merchant's design and goes with the samples.
 */
export async function unpublishedDesign(
    manifest: TemplateManifest,
    shopName: string,
): Promise<{ document: DesignDocument; isStarter: boolean }> {
    const document = defaultDesign(manifest, await themeFromBranding(manifest, shopName));
    const { home } = document.pages;
    const main = SAMPLE_HOME_SECTIONS.map((id) => home?.zones.main?.find((section) => section.id === id)).filter(
        (section): section is SectionInstance => section !== undefined,
    );
    if (main.length < SAMPLE_HOME_SECTIONS.length || !(await showsSamples())) return { document, isStarter: false };
    const slides = await sampleSlides();
    const shown = (await hasFullShop()) ? home!.zones.main! : main;
    const filled = shown.map((section) => {
        const slot = SECTION_SLOTS[section.id];
        return slot ? { ...section, settings: { ...section.settings, slides: slides[slot] } } : section;
    });
    return {
        document: { ...document, pages: { ...document.pages, home: { ...home, zones: { ...home!.zones, main: filled } } } },
        isStarter: true,
    };
}
