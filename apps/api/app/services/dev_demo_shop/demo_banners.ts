import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import {
    type DesignDocument,
    type LocalizedText,
    newSectionId,
    normalizeDesign,
    type Slide,
    TEXT_LIMITS,
    validateDesign,
} from "@raayti/composer";
import type { TemplateManifest } from "@raayti/composer";
import { BANNER_PAIR, HERO, PROMO_TILES } from "@raayti/composer/bazaar";
import { manifestFor } from "@raayti/composer/registry";
import { coerceLink, type LinkValue } from "@raayti/links";
import { DateTime } from "luxon";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

import Media from "#models/media";
import type StorefrontDesign from "#models/storefront_design";
import { draftDocument, loadDraft, publishDocument, publishedVersion, writeDraft } from "#services/composer/design_service";
import { apiRefResolver } from "#services/composer/ref_resolver";
import { defaultDemoCacheDir } from "#services/dev_demo_catalog/guard";
import { type ArtTheme, type BannerCopy, heroArt, parseOklch, promoArt, themeFrom } from "#services/dev_demo_shop/banner_art";
import { MEDIA_DISK, deleteMediaObjects, ingestFile, keyFromPublicUrl } from "#services/media_storage";
import SettingsService from "#services/settings_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

/**
 * LOCAL-DEV ONLY. Gives a demo shop a curated home: slides for the home's hero carousel and its
 * promo tiles, with artwork generated from the shop's own product photos, brand colour and Persian
 * headlines ({@link heroArt} / {@link promoArt}) and ingested through the real media pipeline. Used by
 * `dev:demo-banners`, by `dev:demo-shop` after an import, and by the dev seeder, so a fresh spin and
 * a rebuilt demo shop both come with banners.
 *
 * The slides go into the shop's storefront design through the Composer's own services: the draft
 * (`writeDraft`) and a new published version (`publishDocument`, which busts the storefront caches
 * and revalidates the web), each validated like an editor save. The draft keeps the merchant's
 * other unpublished changes; the published version starts from what shoppers see today. A shop
 * whose template has no Composer manifest is skipped.
 *
 * Idempotent: a shop whose hero or promo tiles already hold slides is left alone (the merchant may
 * have edited them) unless `replace` is set, which swaps the slides and deletes the artwork earlier
 * runs generated. Generated media rows carry `attributes.dev_demo_banner`.
 */

/** Headline copy per demo shop, by root-category position; other shops get generic copy. */
const COPY: Record<string, { hero: Array<BannerCopy | null>; promo: BannerCopy[] }> = {
    electro: {
        hero: [
            { headline: "گوشی‌های پرچمدار ۲۰۲۶", subline: "گارانتی معتبر، ارسال فوری و مشاوره پیش از خرید", cta: "مشاهده گوشی‌ها" },
            { headline: "لپ‌تاپ برای کار و بازی", subline: "از اقتصادی تا حرفه‌ای، انتخاب با خیال راحت", cta: "خرید لپ‌تاپ" },
            null,
            { headline: "صدای بی‌نقص، هر جا که هستی", subline: "هدفون و ایرباد اصل با گارانتی", cta: "مشاهده و خرید" },
            { headline: "ساعت هوشمند، همراه هر روز", subline: "سلامت، ورزش و اعلان‌ها روی مچ دست", cta: "مشاهده و خرید" },
        ],
        promo: [
            { headline: "لوازم جانبی", subline: "شارژر، کابل، قاب و بیشتر", cta: "خرید" },
            { headline: "کامپیوتر و تجهیزات", subline: "مانیتور، کیبورد، ماوس و قطعات", cta: "خرید" },
            { headline: "دوربین", subline: "لحظه‌ها را واضح‌تر ثبت کن", cta: "خرید" },
            { headline: "کنسول بازی", subline: "سرگرمی بی‌پایان در خانه", cta: "خرید" },
        ],
    },
};

const GENERIC_SUBLINES = [
    "جدیدترین مدل‌ها با ارسال سریع",
    "انتخاب‌های محبوب این هفته",
    "کیفیت اصل، قیمت منصفانه",
    "پیشنهادهای ویژه این فصل",
];

/** Hero banners use root categories 0..4 (position 2 is the overlay-copy demo), promo tiles the next four. */
const HERO_CATEGORIES = [0, 1, 2, 3, 4];
const PROMO_CATEGORIES = [5, 6, 7, 8];

interface RootCategory {
    id: number;
    nameFa: string;
    nameEn: string;
}

export interface DemoBannerResult {
    tenantId: number;
    created: number;
    skipped: boolean;
    reason?: string;
}

/** Reads an original from the bucket (or over HTTP for an external row); `null` when unavailable. */
async function readMedia(url: string): Promise<Buffer | null> {
    const key = keyFromPublicUrl(url);
    try {
        if (key !== null) return Buffer.from(await drive.use(MEDIA_DISK).getBytes(key));
        if (!/^https?:\/\//.test(url)) return null;
        const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch {
        return null;
    }
}

/**
 * The categories banners feature: the top-level menu first, then the second level (shops with only a
 * few roots — fashion's men / women / kids — still get nine distinct banners).
 */
async function rootCategories(): Promise<RootCategory[]> {
    const rows = (await currentTrx()
        .from("product_categories as c")
        .leftJoin("product_category_translations as fa", (j) => j.on("fa.category_id", "c.id").andOnVal("fa.locale", "fa"))
        .leftJoin("product_category_translations as en", (j) => j.on("en.category_id", "c.id").andOnVal("en.locale", "en"))
        .where((q) =>
            q
                .whereNull("c.parent_id")
                .orWhereIn("c.parent_id", (sub) => sub.from("product_categories").whereNull("parent_id").select("id")),
        )
        .orderByRaw("(c.parent_id is null) desc")
        .orderBy("c.menu_order", "asc")
        .orderBy("c.id", "asc")
        .select("c.id", "fa.name as name_fa", "en.name as name_en")) as Array<{
        id: number;
        name_fa: string | null;
        name_en: string | null;
    }>;
    return rows.map((row) => ({ id: Number(row.id), nameFa: row.name_fa ?? "", nameEn: row.name_en ?? row.name_fa ?? "" }));
}

/**
 * Up to `limit` product photo originals from a category, one per product: featured first, then the
 * priciest (the flagships a banner would feature, not the accessories filed under the same root).
 */
async function categoryPhotos(categoryId: number | null, limit: number): Promise<Buffer[]> {
    const query = currentTrx()
        .from("products as p")
        .join("product_images as pi", (j) => j.on("pi.product_id", "p.id").andOnVal("pi.position", 0))
        .join("media as m", "m.id", "pi.media_id")
        .whereNull("p.deleted_at")
        .where("p.status", "publish")
        .orderBy("p.featured", "desc")
        .orderByRaw("p.regular_price desc nulls last")
        .orderBy("p.id", "asc")
        .limit(limit * 3)
        .select("m.url");
    if (categoryId !== null) {
        query.whereIn("p.id", (sub) => sub.from("product_category_links").where("category_id", categoryId).select("product_id"));
    }
    const out: Buffer[] = [];
    for (const row of (await query) as Array<{ url: string }>) {
        if (out.length >= limit) break;
        const bytes = await readMedia(row.url);
        if (bytes) out.push(bytes);
    }
    return out;
}

/** Writes generated artwork through the media pipeline and records it as a library image. */
async function ingestArtwork(png: Buffer, name: string, alt: string): Promise<Media> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "raayti-demo-banner-"));
    const file = path.join(dir, `${name}.png`);
    try {
        await fs.writeFile(file, png);
        const saved = await ingestFile(file, {
            variants: [{ name: "large", width: 1024, height: 1024, crop: false }],
            filename: `${name}.png`,
        });
        return await Media.create({
            kind: "image",
            url: saved.url,
            mime: saved.mime ?? "image/webp",
            sizeBytes: saved.sizeBytes,
            width: saved.width,
            height: saved.height,
            alt,
            title: alt,
            filename: `${name}.webp`,
            attributes: { variants: saved.variants, dev_demo_banner: true },
        });
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
}

/** Deletes the artwork earlier runs generated, except the rows the design now shows (`keep`). */
async function removeGenerated(keep: ReadonlySet<number>): Promise<void> {
    const generated = await Media.query().whereRaw("(attributes->>'dev_demo_banner')::boolean is true");
    for (const row of generated) {
        if (keep.has(Number(row.id))) continue;
        await row.delete();
        await deleteMediaObjects({ url: row.url, attributes: row.attributes });
    }
}

/** A demo banner's path as the structured link the storefront resolves (`/category/253` → category 253). */
function coerceLinkOrNull(raw: string): LinkValue | null {
    const result = coerceLink(raw);
    return result.ok ? result.link : null;
}

interface BannerSpec {
    section: "hero" | "promo" | "pair";
    desktop: Media;
    mobile: Media | null;
    link: string;
    alt: { fa: string; en: string };
    overlay: { fa: BannerCopy; en: BannerCopy } | null;
    startsAt?: DateTime | null;
    endsAt?: DateTime | null;
}

/** Plain copy clipped to a slide text limit; `null` when empty. */
function clip(value: string | null | undefined, max: number): string | null {
    const text = [...(value ?? "").trim()].slice(0, max).join("").trim();
    return text.length > 0 ? text : null;
}

/** Both locales' copy as a slide text, or `undefined` without Persian copy. */
function localized(fa: string | null | undefined, en: string | null | undefined, max: number): LocalizedText | undefined {
    const faText = clip(fa, max);
    if (faText === null) return undefined;
    const enText = clip(en, max);
    return enText === null ? { fa: faText } : { fa: faText, en: enText };
}

/** A banner spec as a Composer slide (the section's own fields decide what it may carry). */
function slideOf(spec: BannerSpec): Slide {
    const slide: Slide = {
        id: newSectionId("sl_"),
        image: { media_id: Number(spec.desktop.id) },
        link: coerceLinkOrNull(spec.link),
        alt: localized(spec.alt.fa, spec.alt.en, TEXT_LIMITS.slideAlt) ?? { fa: "بنر" },
    };
    if (spec.mobile) slide.mobile_image = { media_id: Number(spec.mobile.id) };
    const title = localized(spec.overlay?.fa.headline, spec.overlay?.en.headline, TEXT_LIMITS.slideTitle);
    const subtitle = localized(spec.overlay?.fa.subline, spec.overlay?.en.subline, TEXT_LIMITS.slideSubtitle);
    const cta = localized(spec.overlay?.fa.cta, spec.overlay?.en.cta, TEXT_LIMITS.slideCta);
    if (title) slide.title = title;
    if (subtitle) slide.subtitle = subtitle;
    if (cta) slide.cta = cta;
    if (spec.startsAt) slide.starts_at = spec.startsAt.toUTC().toISO()!;
    if (spec.endsAt) slide.ends_at = spec.endsAt.toUTC().toISO()!;
    return slide;
}

/** The section types the demo fills, by spec section (the banner pair only from an artwork pack). */
const SECTION_TYPES = { hero: HERO.type, promo: PROMO_TILES.type, pair: BANNER_PAIR.type } as const;

/** The home's first section of `type` (the one the demo fills), or `undefined`. */
function homeSection(document: DesignDocument, type: string) {
    return document.pages.home?.zones.main?.find((section) => section.type === type);
}

/** Whether the home's hero or promo tiles already hold slides. */
function hasSlides(document: DesignDocument): boolean {
    return Object.values(SECTION_TYPES).some((type) => {
        const slides = homeSection(document, type)?.settings.slides;
        return Array.isArray(slides) && slides.length > 0;
    });
}

/** `document` with the specs' slides in the hero, the promo tiles and the banner pair (a section the home lacks is skipped). */
function withSlides(document: DesignDocument, specs: readonly BannerSpec[]): DesignDocument {
    const next = structuredClone(document);
    for (const [key, type] of Object.entries(SECTION_TYPES)) {
        const section = homeSection(next, type);
        /** Generated art has no banner pair: its automatic category offers (or the merchant's slides) stay. */
        if (key === "pair" && !specs.some((spec) => spec.section === "pair")) continue;
        if (section)
            section.settings = { ...section.settings, slides: specs.filter((spec) => spec.section === key).map(slideOf) };
    }
    return next;
}

/** Validates a design like an editor save; throws with the first issues when the package refuses it. */
async function validated(document: DesignDocument, manifest: TemplateManifest): Promise<DesignDocument> {
    const result = await validateDesign(document, manifest, apiRefResolver);
    if (!result.ok) throw new Error(`demo banners: the design was refused: ${JSON.stringify(result.errors.slice(0, 5))}`);
    return result.document;
}

/** The shop's Composer draft row and manifest, or `null` when its template has none. */
async function composerDesign(): Promise<{ design: StorefrontDesign; manifest: TemplateManifest } | null> {
    const tenant = await db
        .connection("postgres_admin")
        .from("tenants")
        .where("id", String(currentTenantId()))
        .select("template_key", "name")
        .first();
    const manifest = manifestFor(tenant?.template_key);
    if (!tenant || !manifest) return null;
    return { design: await loadDraft(String(tenant.template_key), manifest, String(tenant.name), null, true), manifest };
}

/**
 * Writes the slides into the draft and publishes them: the published version is what shoppers saw
 * before (the draft when nothing was published yet) with the new slides, so the merchant's other
 * unpublished changes stay in the draft only.
 */
async function writeSlides(design: StorefrontDesign, manifest: TemplateManifest, specs: readonly BannerSpec[]): Promise<void> {
    const draft = draftDocument(design, manifest);
    const published = await publishedVersion(design);
    const base = published ? normalizedPublished(published.document, manifest) : draft;
    await writeDraft(design, await validated(withSlides(draft, specs), manifest), null);
    await publishDocument(design, await validated(withSlides(base, specs), manifest), null, {
        source: "publish",
        note: "Demo banners",
    });
}

/** A published document read against the current manifest (like the draft is). */
function normalizedPublished(document: DesignDocument, manifest: TemplateManifest): DesignDocument {
    return normalizeDesign(document, manifest);
}

/** Display sizes of the sections' artwork (desktop / mobile hero, promo tile, desktop / mobile banner pair). */
const PACK_SIZES = {
    hero: [1800, 500],
    heroMobile: [1200, 600],
    promo: [900, 450],
    pair: [1200, 400],
    pairMobile: [1200, 600],
} as const;

/** One banner of an artwork pack: a source image, the category it links to, and its overlay copy. */
interface PackEntry {
    /** Image file name inside the pack folder. */
    file: string;
    /** Root category it links to, matched by its Persian or English name (case-insensitive). */
    category?: string;
    /** Explicit link instead of a category (a shop path such as `/deals`). */
    link?: string;
    fa: PackCopy;
    en: PackCopy;
}

/** Overlay copy of a pack banner; promo tiles usually have no subline or button. */
interface PackCopy {
    headline: string;
    subline?: string;
    cta?: string;
}

/** Pack copy in the shape a slide takes (missing parts become empty and are left out). */
function overlayOf(entry: PackEntry): { fa: BannerCopy; en: BannerCopy } {
    const full = (copy: PackCopy): BannerCopy => ({ headline: copy.headline, subline: copy.subline ?? "", cta: copy.cta ?? "" });
    return { fa: full(entry.fa), en: full(entry.en) };
}

/** `pack.json`: hand-made artwork that replaces the generated art for one shop. */
interface ArtworkPack {
    hero: PackEntry[];
    promo: PackEntry[];
    /** The two banners beside each other under the offers (optional; without it the automatic offers show). */
    pair?: PackEntry[];
}

/**
 * The shop's artwork pack, if one exists at `<demo cache>/banners/<slug>/pack.json`: ready-made
 * images (e.g. generated with an image model from the prompts in the research notes) plus overlay
 * copy. Lives in the demo cache, outside the repo, like every other piece of demo content.
 */
async function readArtworkPack(slug: string): Promise<{ dir: string; pack: ArtworkPack } | null> {
    const dir = path.join(process.env.DEMO_CACHE_DIR ?? defaultDemoCacheDir(), "banners", slug);
    try {
        const pack = JSON.parse(await fs.readFile(path.join(dir, "pack.json"), "utf8")) as ArtworkPack;
        return { dir, pack };
    } catch {
        return null;
    }
}

/**
 * Crop a pack image to a section's ratio at the source's full resolution (never downscaled here:
 * the media pipeline caps the stored original and the storefront optimizer sizes it per screen, so
 * every pixel the artist made stays available to retina screens). Hero art keeps its subject on the
 * physical left (the copy sits on the right in RTL), so the narrower mobile crop is anchored left;
 * the rest crop centred.
 */
async function fitPackImage(file: string, [width, height]: readonly [number, number], anchorLeft = false): Promise<Buffer> {
    const meta = await sharp(file).metadata();
    const sourceWidth = meta.width ?? width;
    const sourceHeight = meta.height ?? height;
    const scale = Math.min(sourceWidth / width, sourceHeight / height);
    return sharp(file)
        .resize(Math.round(width * scale), Math.round(height * scale), {
            fit: "cover",
            position: anchorLeft ? "left" : "centre",
        })
        .png()
        .toBuffer();
}

async function specsFromPack(source: { dir: string; pack: ArtworkPack }, log: (m: string) => void): Promise<BannerSpec[]> {
    const roots = await rootCategories();
    const fold = (text: string) => text.trim().toLowerCase();
    const linkFor = (entry: PackEntry): string => {
        if (entry.link) return entry.link;
        const wanted = fold(entry.category ?? "");
        const root = roots.find((r) => fold(r.nameFa) === wanted || fold(r.nameEn) === wanted);
        return root ? `/category/${root.id}` : "/products";
    };
    const specs: BannerSpec[] = [];
    for (const [index, entry] of source.pack.hero.entries()) {
        const file = path.join(source.dir, entry.file);
        log(`  hero ${index + 1}: ${entry.fa.headline}`);
        const desktop = await ingestArtwork(
            await fitPackImage(file, PACK_SIZES.hero),
            `demo-hero-${index + 1}`,
            entry.fa.headline,
        );
        const mobile = await ingestArtwork(
            await fitPackImage(file, PACK_SIZES.heroMobile, true),
            `demo-hero-${index + 1}-mobile`,
            entry.fa.headline,
        );
        specs.push({
            section: "hero",
            desktop,
            mobile,
            link: linkFor(entry),
            alt: { fa: entry.fa.headline, en: entry.en.headline },
            overlay: overlayOf(entry),
        });
    }
    for (const [index, entry] of source.pack.promo.entries()) {
        log(`  promo ${index + 1}: ${entry.fa.headline}`);
        const desktop = await ingestArtwork(
            await fitPackImage(path.join(source.dir, entry.file), PACK_SIZES.promo),
            `demo-promo-${index + 1}`,
            entry.fa.headline,
        );
        specs.push({
            section: "promo",
            desktop,
            mobile: null,
            link: linkFor(entry),
            alt: { fa: entry.fa.headline, en: entry.en.headline },
            overlay: overlayOf(entry),
        });
    }
    for (const [index, entry] of (source.pack.pair ?? []).slice(0, 2).entries()) {
        const file = path.join(source.dir, entry.file);
        log(`  pair ${index + 1}: ${entry.fa.headline}`);
        const desktop = await ingestArtwork(
            await fitPackImage(file, PACK_SIZES.pair),
            `demo-pair-${index + 1}`,
            entry.fa.headline,
        );
        const mobile = await ingestArtwork(
            await fitPackImage(file, PACK_SIZES.pairMobile, true),
            `demo-pair-${index + 1}-mobile`,
            entry.fa.headline,
        );
        specs.push({
            section: "pair",
            desktop,
            mobile,
            link: linkFor(entry),
            alt: { fa: entry.fa.headline, en: entry.en.headline },
            overlay: overlayOf(entry),
        });
    }
    return specs;
}

/** Artwork composed from the shop's own photos, brand accent and headlines (no artwork pack). */
async function generatedSpecs(slug: string, roots: RootCategory[], log: (m: string) => void): Promise<BannerSpec[]> {
    const branding = await new SettingsService().all("branding");
    const accent = parseOklch(String(branding.palette_accent ?? "")) ?? { l: 0.6, c: 0.14, h: 250 };
    const shopEn = slug.charAt(0).toUpperCase() + slug.slice(1);
    const copy = COPY[slug];
    const specs: BannerSpec[] = [];
    const heroShifts = [0, 35, -40, 70, -80];

    for (const [index, rootIndex] of HERO_CATEGORIES.entries()) {
        const root = roots[rootIndex % roots.length]!;
        const photos = await categoryPhotos(root.id, 3);
        if (photos.length === 0) continue;
        const theme: ArtTheme = themeFrom(accent, heroShifts[index] ?? 0);
        const baked = copy
            ? (copy.hero[index] ?? null)
            : index === 2
              ? null
              : {
                    headline: root.nameFa,
                    subline: GENERIC_SUBLINES[index % GENERIC_SUBLINES.length]!,
                    cta: "مشاهده و خرید",
                };
        const overlay =
            baked === null
                ? {
                      fa: {
                          headline: `${root.nameFa}، انتخاب هوشمند`,
                          subline: "پرفروش‌ترین‌های این هفته در یک نگاه",
                          cta: "مشاهده",
                      },
                      en: {
                          headline: `${root.nameEn}, chosen smart`,
                          subline: "This week's best sellers at a glance",
                          cta: "Shop now",
                      },
                  }
                : null;
        const label = baked?.headline ?? overlay!.fa.headline;
        log(`  hero ${index + 1}: ${label}`);
        const desktop = await ingestArtwork(await heroArt(photos, theme, baked, "desktop"), `demo-hero-${index + 1}`, label);
        const mobile = await ingestArtwork(await heroArt(photos, theme, baked, "mobile"), `demo-hero-${index + 1}-mobile`, label);
        specs.push({
            section: "hero",
            desktop,
            mobile,
            link: `/category/${root.id}`,
            alt: { fa: label, en: `${root.nameEn} — ${shopEn}` },
            overlay,
            endsAt: index === 0 ? DateTime.utc().plus({ days: 21 }) : null,
            /** The last one demonstrates scheduling: it goes live next month. */
            startsAt: index === HERO_CATEGORIES.length - 1 ? DateTime.utc().plus({ days: 30 }) : null,
        });
    }

    const promoRoots = PROMO_CATEGORIES;
    for (const [index, rootIndex] of promoRoots.entries()) {
        const root = roots[rootIndex % roots.length]!;
        const photos = await categoryPhotos(root.id, 1);
        const tile = copy?.promo[index] ?? {
            headline: root.nameFa,
            subline: GENERIC_SUBLINES[index % GENERIC_SUBLINES.length]!,
            cta: "خرید",
        };
        log(`  promo ${index + 1}: ${tile.headline}`);
        const desktop = await ingestArtwork(
            await promoArt(photos[0], themeFrom(accent, -25 + index * 20), tile),
            `demo-promo-${index + 1}`,
            tile.headline,
        );
        specs.push({
            section: "promo",
            desktop,
            mobile: null,
            link: `/category/${root.id}`,
            alt: { fa: tile.headline, en: `${root.nameEn} — ${shopEn}` },
            overlay: null,
        });
    }

    return specs;
}

async function seedInTenant(
    tenantId: number,
    slug: string,
    replace: boolean,
    log: (m: string) => void,
): Promise<DemoBannerResult> {
    const target = await composerDesign();
    if (!target) return { tenantId, created: 0, skipped: true, reason: "the template has no Composer design" };
    const { design, manifest } = target;
    if (!replace) {
        const published = await publishedVersion(design);
        const shown = published ? normalizedPublished(published.document, manifest) : null;
        if (hasSlides(draftDocument(design, manifest)) || (shown && hasSlides(shown))) {
            return { tenantId, created: 0, skipped: true, reason: "has banners" };
        }
    }
    const roots = await rootCategories();
    if (roots.length === 0) return { tenantId, created: 0, skipped: true, reason: "no categories" };
    const pack = await readArtworkPack(slug);
    if (pack) log(`  using the artwork pack in ${pack.dir}`);
    const specs = pack ? await specsFromPack(pack, log) : await generatedSpecs(slug, roots, log);
    await writeSlides(design, manifest, specs);
    if (replace) {
        const keep = new Set(
            specs.flatMap((spec) => [Number(spec.desktop.id), ...(spec.mobile ? [Number(spec.mobile.id)] : [])]),
        );
        await removeGenerated(keep);
    }
    return { tenantId, created: specs.length, skipped: false };
}

/**
 * Seeds the demo banners of one tenant (by id) inside its RLS-scoped tenant context. Never call it
 * from production code paths — callers are dev-only commands and the dev seeder.
 */
export async function seedDemoBanners(
    tenantId: number,
    options: { replace?: boolean; log?: (message: string) => void } = {},
): Promise<DemoBannerResult> {
    let result: DemoBannerResult = { tenantId, created: 0, skipped: true };
    const tenant = await db.connection("postgres_admin").from("tenants").where("id", tenantId).select("slug").first();
    const slug = String(tenant?.slug ?? "");
    await forEachTenant(async () => {
        result = await seedInTenant(tenantId, slug, options.replace ?? false, options.log ?? (() => undefined));
    }, tenantId);
    return result;
}
