import { checkPlainText, newSectionId, TEXT_LIMITS } from "@calibra/composer";
import { linkRef, refKey } from "@calibra/links";
import type { LocalizedText, Slide } from "@calibra/composer";
import { LEGACY_PLACEMENTS } from "@calibra/composer/bazaar";

import Banner from "#models/banner";
import type BannerTranslation from "#models/banner_translation";
import { type ResolvedRefs, resolveRefs } from "#services/composer/ref_resolver";
import { linkStates } from "#services/links/link_service";
import { bannerLink } from "#services/merchandising/banner_links";
import { currentTenantId } from "#services/tenant_context";

/**
 * Banner adoption (spec §10.2). A banner section of the shipped default composition still reads the
 * shop's legacy `banners` placement. The first time an editor opens its slides, the editor asks for
 * that placement's banners as Composer slides and writes them into the DRAFT as an ordinary,
 * undoable change; the published shop keeps reading the `banners` table until that draft is
 * published. Nothing here writes: the merchant can still walk away.
 *
 * What is copied: every banner of the placement with desktop artwork that has not ended yet (live,
 * scheduled, or switched off — the latter as `active: false`), in display order, with both locales'
 * texts, its link and its window. Texts and links go through the package's rules, so an adopted
 * slide always passes the validator (an unusable link is dropped, an over-long text is trimmed, a
 * missing Persian alt borrows the next best text).
 */

export interface LegacySlides {
    placements: Record<string, Slide[]>;
    refs: Pick<ResolvedRefs, "media">;
}

/** Plain text clipped to `max` characters, or `null` when nothing usable is left. */
function clean(raw: string | null | undefined, max: number): string | null {
    if (!raw) return null;
    const result = checkPlainText(raw, { maxLength: Number.MAX_SAFE_INTEGER });
    if (!result.ok) return null;
    const text = result.value.trim();
    if (text.length === 0) return null;
    return [...text].slice(0, max).join("").trim() || null;
}

type CopyKey = "alt" | "title" | "subtitle" | "ctaLabel";

function localized(rows: BannerTranslation[], key: CopyKey, max: number): LocalizedText | null {
    const fa = clean(rows.find((row) => row.locale === "fa")?.[key], max);
    const en = clean(rows.find((row) => row.locale === "en")?.[key], max);
    if (!fa && !en) return null;
    return en ? { fa: fa ?? "", en } : { fa: fa ?? "" };
}

/** The alt text a slide must have in Persian: the banner's alt, else its title, else the fallback. */
function altText(rows: BannerTranslation[], fallback: string): LocalizedText {
    const alt = localized(rows, "alt", TEXT_LIMITS.slideAlt);
    const title = localized(rows, "title", TEXT_LIMITS.slideAlt);
    const fa = alt?.fa || title?.fa || alt?.en || title?.en || clean(fallback, TEXT_LIMITS.slideAlt) || "بنر";
    const en = alt?.en || title?.en;
    return en ? { fa, en } : { fa };
}

/** One legacy banner row → a Composer slide (`null` without desktop artwork). */
export function bannerToSlide(banner: Banner, fallbackAlt: string): Slide | null {
    if (banner.desktopMediaId === null) return null;
    const rows = banner.translations ?? [];
    const slide: Slide = {
        id: newSectionId("sl_"),
        image: { media_id: Number(banner.desktopMediaId) },
        mobile_image: banner.mobileMediaId === null ? null : { media_id: Number(banner.mobileMediaId) },
        link: bannerLink(banner),
        alt: altText(rows, fallbackAlt),
    };
    const title = localized(rows, "title", TEXT_LIMITS.slideTitle);
    const subtitle = localized(rows, "subtitle", TEXT_LIMITS.slideSubtitle);
    const cta = localized(rows, "ctaLabel", TEXT_LIMITS.slideCta);
    if (title?.fa) slide.title = title;
    if (subtitle?.fa) slide.subtitle = subtitle;
    if (cta?.fa) slide.cta = cta;
    if (banner.startsAt) slide.starts_at = banner.startsAt.toUTC().toISO();
    if (banner.endsAt) slide.ends_at = banner.endsAt.toUTC().toISO();
    if (!banner.isActive) slide.active = false;
    return slide;
}

/**
 * Every legacy placement's adoptable banners as slides, plus their artwork resolved for the
 * editor's thumbnails. Banners that already ended, or whose artwork is gone, are left behind.
 */
export async function legacySlides(locale: string, fallbackAlt: string, now: Date): Promise<LegacySlides> {
    const rows = await Banner.query()
        .where("tenant_id", String(currentTenantId()))
        .whereIn("placement", LEGACY_PLACEMENTS)
        .whereNotNull("desktop_media_id")
        .where((query) => query.whereNull("ends_at").orWhere("ends_at", ">", now))
        .preload("translations")
        .orderBy("position", "asc")
        .orderBy("id", "asc");
    const placements: Record<string, Slide[]> = Object.fromEntries(LEGACY_PLACEMENTS.map((key) => [key, []]));
    const media = new Set<number>();
    for (const row of rows) {
        const slide = bannerToSlide(row, fallbackAlt);
        if (!slide) continue;
        placements[row.placement]!.push(slide);
        media.add(slide.image.media_id);
        if (slide.mobile_image) media.add(slide.mobile_image.media_id);
    }
    const resolved = await resolveRefs({ media: [...media], collections: [], categories: [] }, locale);
    /** A link to a row this shop no longer has would fail validation: the slide keeps no link. */
    const refs = Object.values(placements)
        .flat()
        .map((slide) => (slide.link ? linkRef(slide.link) : null))
        .filter((ref) => ref !== null);
    const states = refs.length ? await linkStates(refs) : new Map<string, { published: boolean }>();
    for (const slides of Object.values(placements)) {
        for (const slide of slides) {
            const ref = slide.link ? linkRef(slide.link) : null;
            if (ref && !states.has(refKey(ref.kind, ref.id))) slide.link = null;
        }
    }
    /** A slide whose desktop artwork no longer exists would fail validation: leave it behind. */
    for (const key of Object.keys(placements)) {
        placements[key] = placements[key]!.filter((slide) => resolved.media[String(slide.image.media_id)]).map((slide) =>
            slide.mobile_image && !resolved.media[String(slide.mobile_image.media_id)] ? { ...slide, mobile_image: null } : slide,
        );
    }
    return { placements, refs: { media: resolved.media } };
}
