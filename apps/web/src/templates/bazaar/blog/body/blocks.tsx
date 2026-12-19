import type {
    ButtonAlign,
    ButtonVariant,
    CalloutTone,
    EmbedProvider,
    GalleryColumns,
    GalleryLayout,
    PostImageAlign,
    PostImageSize,
    ProductCardLayout,
} from "@raayti/composer/post";
import { logoUrl, providerBrand, providerName } from "@raayti/shared/provider-logos";
import { ArrowDown, Info, Lightbulb, type LucideIcon, OctagonX, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { rankOrdinal } from "#/lib/blog/ordinal";
import { type CardProduct, cardRating } from "#/lib/client/card-product";
import type { PostBodyGalleryItem, PostBodyImage, PostBodyPick, PostTocEntry } from "#/lib/content/post-body";
import { formatNumber } from "#/lib/format";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";

import { cn } from "../../lib/cn";
import { canQuickAdd, isSoldOut, productHref } from "../../lib/product";
import { AddToCartButton } from "../../product/add-to-cart-button";
import { PriceBlock } from "../../product/price-block";
import { ProductImage } from "../../product/product-image";
import { Rating } from "../../product/rating";
import { slideLabels } from "../../ui/carousel-labels";
import { ChevronForward } from "../../ui/layout";
import { ShopLink } from "../../ui/link";
import { Rail } from "../../ui/rail";
import { buttonClasses, FOCUS_RING } from "../../ui/styles";
import { CopyCode } from "../copy-code";
import { PostTocDisclosure } from "../post-toc";

import { EmbedFacade } from "./embed-facade";
import { GalleryCarousel, GalleryGrid } from "./gallery-grid";
import { ZoomablePicture } from "./image-lightbox";
import type { LightboxLabels } from "./image-lightbox";
import { PostImage } from "./post-image";

/**
 * The bazaar renderers of a post body's rich blocks (blog spec §5): pictures, callouts, code,
 * video, galleries, the product picks and shelves, buttons and the inline table of contents. Server
 * components; the client islands are the picture (optimizer props) and its lightbox, the video
 * facade, the gallery, the copy-code button and add to cart. Every block keeps `my-8 lg:my-10`;
 * the ones that may grow into the gutters from `xl` carry `data-wide`.
 */

/** Vertical rhythm of every block in the reading column. */
const BLOCK = "my-8 lg:my-10";

/** A straight 3px accent bar at the start edge (a pseudo-element: a `border-s` on a rounded box renders curved). */
const START_BAR = "relative ps-4 before:absolute before:inset-y-1 before:start-0 before:w-[3px] before:rounded-full";

/** Pictures narrower than this open no lightbox: there is nothing larger to see. */
const ZOOM_MIN_WIDTH = 480;

/** `sizes` per picture width in the 40rem column; a full picture grows to 48rem at `xl` on a post without a side panel (`data-wide`). */
const IMAGE_SIZES: Record<PostImageSize, string> = {
    small: "(min-width: 768px) 213px, 100vw",
    medium: "(min-width: 768px) 427px, 100vw",
    full: "(min-width: 1280px) 768px, (min-width: 768px) 640px, 100vw",
};

/** A full picture takes the column (and, `data-wide`, the gutters' share from `xl`) by itself: no width, no auto margins. */
const IMAGE_WIDTH: Record<PostImageSize, string> = { small: "md:w-1/3", medium: "md:w-2/3", full: "" };
const IMAGE_ALIGN: Record<PostImageAlign, string> = { start: "me-auto", center: "mx-auto", end: "ms-auto" };

/** The caption under a picture or a gallery tile: start-aligned, after a straight hairline bar. */
const CAPTION =
    "relative ps-3 text-start text-meta text-pretty text-muted-foreground before:absolute before:inset-y-1 before:start-0 before:w-0.5 before:rounded-full before:bg-divider";

/** The lightbox copy for a body picture or gallery, prepared on the server. */
function useLightboxLabels(items: readonly { caption?: string; alt: string }[]): LightboxLabels {
    const t = useTranslations("bazaar.blog.body");
    const locale = useLocale();
    const count = items.length;
    return {
        titles:
            count > 1
                ? slideLabels(count, (index, total) => t("imageOf", { index, count: total }), locale)
                : [items[0]?.alt || t("image")],
        counters: slideLabels(count, (index, total) => t("counter", { index, count: total }), locale),
        previous: t("previousImage"),
        next: t("nextImage"),
    };
}

export function PostFigure({ image }: { image: PostBodyImage }) {
    const t = useTranslations("bazaar.blog.body");
    const picture = {
        mediaId: image.mediaId,
        url: image.url,
        width: image.width,
        height: image.height,
        alt: image.alt,
        caption: image.caption,
    };
    const labels = useLightboxLabels([picture]);
    const full = image.size === "full";
    const zoomable = (image.width ?? 0) >= ZOOM_MIN_WIDTH;
    return (
        <figure
            data-wide={full ? "" : undefined}
            className={cn(BLOCK, "flex flex-col gap-3", IMAGE_WIDTH[image.size], !full && IMAGE_ALIGN[image.align])}
        >
            {zoomable ? (
                <ZoomablePicture
                    picture={picture}
                    zoomLabel={t("zoom")}
                    labels={labels}
                    sizes={IMAGE_SIZES[image.size]}
                    priority={image.priority}
                    className="rounded-card"
                />
            ) : (
                <div className="overflow-hidden rounded-card bg-muted media-shimmer">
                    <PostImage
                        src={image.url}
                        alt={image.alt}
                        width={image.width}
                        height={image.height}
                        sizes={IMAGE_SIZES[image.size]}
                        priority={image.priority}
                    />
                </div>
            )}
            {image.caption ? <figcaption className={CAPTION}>{image.caption}</figcaption> : null}
        </figure>
    );
}

const CALLOUT: Record<CalloutTone, { icon: LucideIcon; bar: string; ink: string }> = {
    info: { icon: Info, bar: "before:bg-info", ink: "text-info-ink" },
    tip: { icon: Lightbulb, bar: "before:bg-success", ink: "text-success-ink" },
    warning: { icon: TriangleAlert, bar: "before:bg-warning", ink: "text-warning-ink" },
    danger: { icon: OctagonX, bar: "before:bg-danger", ink: "text-danger-ink" },
};

/**
 * A callout: a quiet muted box whose tone shows only in its straight start bar and its icon; the
 * title in ink, the body a step smaller than the text. Two in a row sit closer together.
 */
export function PostCallout({ tone, title, children }: { tone: CalloutTone; title?: string; children: ReactNode }) {
    const t = useTranslations("bazaar.blog.body.callout");
    const look = CALLOUT[tone];
    const Icon = look.icon;
    return (
        <aside
            role="note"
            data-tone={tone}
            className={cn(
                BLOCK,
                "relative flex gap-3 rounded-card bg-muted/70 p-4 ps-5 lg:p-5 lg:ps-6",
                "before:absolute before:inset-y-3 before:start-0 before:w-[3px] before:rounded-full",
                look.bar,
                "[&:has(+&)]:mb-4 [&+&]:mt-4",
            )}
        >
            <Icon aria-hidden="true" className={cn("mt-[0.4em] size-5 shrink-0", look.ink)} />
            <div
                className={cn(
                    "min-w-0 flex-1 text-[0.9375rem] leading-[1.95] lg:text-article",
                    "[&_ol]:my-3 [&_p]:mb-3 [&_ul]:my-3 [&>*:last-child]:mb-0",
                )}
            >
                <p className="mb-1! font-bold text-foreground">{title ?? t(tone)}</p>
                {children}
            </div>
        </aside>
    );
}

/** A code block: a muted frame, a header row with the language and a copy button, the code left to right. */
export function PostCode({ language, text }: { language?: string; text: string }) {
    const t = useTranslations("bazaar.blog.body");
    return (
        <figure dir="ltr" className={cn(BLOCK, "overflow-hidden rounded-card bg-muted text-start text-foreground")}>
            <figcaption className="flex h-10 items-center justify-between gap-3 border-b border-divider/70 px-4">
                <span className="font-mono text-meta text-muted-foreground uppercase">{language}</span>
                <CopyCode text={text} label={t("copy")} copied={t("copied")} />
            </figcaption>
            <pre
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolled code block takes focus so a keyboard can scroll it (axe scrollable-region-focusable)
                tabIndex={0}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the code must stay a <pre> (whitespace); the role names the focusable scroll region
                role="region"
                aria-label={language ? t("codeIn", { language }) : t("code")}
                className={cn(
                    "overflow-x-auto p-4 font-mono text-[0.875rem] leading-[1.8] whitespace-pre scroll-shadow-x [--scroll-shadow-bg:var(--color-muted)] [tab-size:4]",
                    FOCUS_RING,
                    "focus-visible:ring-inset focus-visible:ring-offset-0",
                )}
            >
                <code>{text}</code>
            </pre>
        </figure>
    );
}

export function PostEmbed({
    provider,
    src,
    pageUrl,
    caption,
}: {
    provider: EmbedProvider;
    src: string;
    pageUrl: string;
    caption?: string;
}) {
    const t = useTranslations("bazaar.blog.body");
    const locale = useLocale();
    const name = providerName(provider, locale) ?? provider;
    const logo = providerBrand(provider)?.logo;
    return (
        <figure className={BLOCK}>
            <EmbedFacade
                src={src}
                pageUrl={pageUrl}
                title={caption ?? t("videoOn", { provider: name })}
                caption={caption}
                provider={name}
                playLabel={t("playVideo")}
                openLabel={t("openOn", { provider: name })}
                logoSrc={logo ? logoUrl(logo) : undefined}
            />
        </figure>
    );
}

export function PostGallery({
    items,
    layout,
    columns,
}: {
    items: PostBodyGalleryItem[];
    layout: GalleryLayout;
    columns: GalleryColumns;
}) {
    const t = useTranslations("bazaar.blog.body");
    const locale = useLocale();
    const titles = slideLabels(items.length, (index, count) => t("imageOf", { index, count }), locale);
    const lightbox = useLightboxLabels(items);
    if (layout === "carousel") {
        return (
            <div className={BLOCK}>
                <GalleryCarousel
                    items={items}
                    label={t("gallery")}
                    labels={{ slide: titles, pause: t("pause"), play: t("play") }}
                    counters={slideLabels(items.length, (index, count) => t("slideCounter", { index, count }), locale)}
                    previous={t("previousImage")}
                    next={t("nextImage")}
                />
            </div>
        );
    }
    return (
        <figure className={BLOCK} aria-label={t("gallery")} data-wide={columns === 3 ? "" : undefined}>
            <GalleryGrid
                items={items}
                columns={columns}
                zoomLabels={slideLabels(items.length, (index, count) => t("zoomImage", { index, count }), locale)}
                lightbox={lightbox}
            />
        </figure>
    );
}

/** The stock line of a pick: a dot and «موجود» / «ناموجود». */
function StockLine({ product }: { product: CardProduct }) {
    const t = useTranslations("bazaar.blog.body.pick");
    const out = isSoldOut(product);
    return (
        <span
            className={cn("inline-flex items-center gap-1.5 text-meta font-medium", out ? "text-danger-ink" : "text-success-ink")}
        >
            <span aria-hidden="true" className={cn("size-1.5 rounded-full", out ? "bg-danger" : "bg-success")} />
            {out ? t("outOfStock") : t("inStock")}
        </span>
    );
}

/**
 * A pick's actions: a simple product in stock adds to the cart from here (with a quiet link to its
 * page), a variable one goes to its page to choose («انتخاب و خرید»), and one out of stock only links
 * to its page.
 */
function PickActions({ product }: { product: CardProduct }) {
    const t = useTranslations("bazaar.blog.body.pick");
    const href = productHref(product);
    const name = product.name ?? "";
    if (canQuickAdd(product)) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <AddToCartButton productId={product.id} name={name} variant="labelled" />
                <ShopLink href={href} className={buttonClasses({ variant: "outline", size: "md" })}>
                    {t("view")}
                </ShopLink>
            </div>
        );
    }
    if (product.type === "variable" && !isSoldOut(product)) {
        return (
            <ShopLink href={href} className={buttonClasses({ variant: "primary", size: "md" })}>
                {t("choose")}
                <ChevronForward className="size-4" />
            </ShopLink>
        );
    }
    return (
        <ShopLink href={href} className={buttonClasses({ variant: "outline", size: "md" })}>
            {t("view")}
        </ShopLink>
    );
}

/** «انتخاب اول» … the ribbon of a ranked pick. */
function PickRibbon({ pick }: { pick: PostBodyPick }) {
    const t = useTranslations("bazaar.blog.body.pick");
    const locale = useLocale();
    return (
        <span className="inline-flex self-start rounded-pill bg-accent-soft px-3 py-1 text-meta font-bold text-accent-ink">
            {pick.rank === 1 ? t("top") : t("rank", { ordinal: rankOrdinal(pick.rank, locale) })}
        </span>
    );
}

/**
 * A product the writer picked, as a buy card: the product photo on white at the start, then the
 * rank ribbon (when the post has two picks or more), the name, the rating, the writer's note as the
 * verdict line, and a bottom row with the price, the stock and the actions. The card is the target
 * of the picks summary's «بررسی» anchor.
 */
export function PostPick({ product, note, pick }: { product: CardProduct; note?: string; pick?: PostBodyPick }) {
    const href = productHref(product);
    const name = product.name ?? "";
    const rating = cardRating(product);
    return (
        <article
            id={pick?.id}
            className={cn(
                BLOCK,
                "grid scroll-mt-[calc(var(--sticky-top)+2rem)] gap-5 rounded-tile bg-surface p-4 ring-1 ring-divider sm:grid-cols-[12rem_minmax(0,1fr)] sm:p-6",
            )}
        >
            <ShopLink
                href={href}
                tabIndex={-1}
                aria-hidden="true"
                className="relative mx-auto block aspect-square w-full max-w-48 self-start overflow-hidden rounded-card bg-surface sm:max-w-none"
            >
                <ProductImage
                    src={productImageSrc(product)}
                    alt=""
                    sizes="(min-width: 640px) 192px, 14rem"
                    className={cn(isSoldOut(product) && "opacity-55 grayscale")}
                />
            </ShopLink>
            <div className="flex min-w-0 flex-col gap-3">
                {pick && pick.count >= 2 ? <PickRibbon pick={pick} /> : null}
                <h3 className="font-heading text-article-h3 font-extrabold text-balance text-foreground lg:text-article-h3-lg">
                    <ShopLink
                        href={href}
                        className={cn(
                            "line-clamp-2 rounded-control decoration-accent decoration-2 underline-offset-[0.4em] hover:underline",
                            FOCUS_RING,
                        )}
                    >
                        <bdi>{name}</bdi>
                    </ShopLink>
                </h3>
                {rating ? <Rating average={rating.average} count={rating.count} className="text-meta" /> : null}
                {note ? (
                    <p className={cn(START_BAR, "text-article text-pretty text-foreground before:bg-accent lg:text-article-lg")}>
                        {note}
                    </p>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-divider pt-4">
                    <div className="flex flex-col gap-1">
                        <PriceBlock
                            effective={product.effective_price}
                            regular={product.regular_price}
                            onSale={product.on_sale}
                            soldOut={isSoldOut(product)}
                            size="lg"
                            layout="inline"
                            align="start"
                            readable
                        />
                        <StockLine product={product} />
                    </div>
                    <PickActions product={product} />
                </div>
            </div>
        </article>
    );
}

/**
 * The compact product card: one full-width row (photo, name with the pick's ribbon and note, price,
 * one round action). The whole row links to the product; the `+` adds a simple product in stock.
 */
export function PostCompactPick({ product, note, pick }: { product: CardProduct; note?: string; pick?: PostBodyPick }) {
    const t = useTranslations("bazaar.blog.body.pick");
    const locale = useLocale();
    const href = productHref(product);
    const name = product.name ?? "";
    return (
        <article
            id={pick?.id}
            className={cn(
                BLOCK,
                "group relative grid scroll-mt-[calc(var(--sticky-top)+2rem)] grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-4 rounded-tile bg-surface p-3 ring-1 ring-divider transition-shadow hover:ring-border-strong sm:grid-cols-[5rem_minmax(0,1fr)_auto]",
            )}
        >
            <div className="relative aspect-square overflow-hidden rounded-card bg-surface">
                <ProductImage
                    src={productImageSrc(product)}
                    alt=""
                    sizes="5rem"
                    className={cn(isSoldOut(product) && "opacity-55 grayscale")}
                />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
                {pick && pick.count >= 2 ? (
                    <span className="text-meta font-bold text-accent-ink">
                        {pick.rank === 1 ? t("top") : t("rank", { ordinal: rankOrdinal(pick.rank, locale) })}
                    </span>
                ) : null}
                <p className="line-clamp-2 text-[0.9375rem] leading-7 font-bold text-foreground">
                    <ShopLink href={href} className={cn("rounded-control after:absolute after:inset-0", FOCUS_RING)}>
                        <bdi>{name}</bdi>
                    </ShopLink>
                </p>
                {note ? <p className="line-clamp-2 text-meta text-pretty text-muted-foreground">{note}</p> : null}
                <PriceBlock
                    effective={product.effective_price}
                    regular={product.regular_price}
                    onSale={product.on_sale}
                    soldOut={isSoldOut(product)}
                    size="sm"
                    layout="inline"
                    align="start"
                    readable
                />
            </div>
            {canQuickAdd(product) ? (
                <AddToCartButton productId={product.id} name={name} className="size-10" />
            ) : (
                <span aria-hidden="true" className="grid size-10 place-items-center text-muted-foreground">
                    <ChevronForward className="size-5" />
                </span>
            )}
        </article>
    );
}

export function PostProductCard({
    product,
    layout,
    note,
    pick,
}: {
    product: CardProduct;
    layout: ProductCardLayout;
    note?: string;
    pick?: PostBodyPick;
}) {
    if (layout === "compact") return <PostCompactPick product={product} note={note} pick={pick} />;
    return <PostPick product={product} note={note} pick={pick} />;
}

/**
 * A product in a shelf, on the reading scale: the photo on white in a hairline square, the name in
 * two lines, the rating and the price. The whole tile links to the product.
 */
export function PostProductTile({ product, sizes }: { product: CardProduct; sizes: string }) {
    const rating = cardRating(product);
    const soldOut = isSoldOut(product);
    return (
        <article className="group relative flex h-full flex-col gap-2.5">
            <div className="relative aspect-square overflow-hidden rounded-card bg-surface ring-1 ring-divider">
                <ProductImage
                    src={productImageSrc(product)}
                    alt=""
                    sizes={sizes}
                    className={cn(
                        "transition-transform duration-500 ease-out-expo group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:transform-none",
                        soldOut && "opacity-55 grayscale",
                    )}
                />
            </div>
            <p className="line-clamp-2 min-h-14 text-[0.9375rem] leading-7 font-bold text-foreground">
                <ShopLink
                    href={productHref(product)}
                    className={cn(
                        "rounded-control decoration-accent decoration-2 underline-offset-[0.4em] after:absolute after:inset-0 group-hover:underline",
                        FOCUS_RING,
                    )}
                >
                    <bdi>{product.name ?? ""}</bdi>
                </ShopLink>
            </p>
            {rating ? <Rating average={rating.average} count={rating.count} className="text-meta" /> : null}
            <PriceBlock
                effective={product.effective_price}
                regular={product.regular_price}
                onSale={product.on_sale}
                soldOut={soldOut}
                size="md"
                align="start"
                readable
                className="mt-auto"
            />
        </article>
    );
}

/** `sizes` of a shelf tile: about a fifth of the wide column on desktop, under half the phone. */
const TILE_SIZES = "(min-width: 1280px) 13rem, (min-width: 640px) 30vw, 45vw";

/**
 * A shelf's title row: the magazine's ink rule with the title in the heading face (a `<p>`, not a
 * heading, so it never breaks the post's outline) and the collection's «مشاهدهٔ همه» at the end.
 */
function ShelfTitle({ title, collection }: { title?: string; collection?: { slug: string; title: string } }) {
    const t = useTranslations("bazaar.blog.body");
    const label = title ?? collection?.title;
    if (!label && !collection) return null;
    return (
        <div className="mb-5 flex items-baseline justify-between gap-4 border-t-2 border-foreground pt-3">
            <p className="font-heading text-article-h3 font-extrabold text-balance text-foreground lg:text-article-h3-lg">
                {label}
            </p>
            {collection ? (
                <ShopLink
                    href={routes.collection.generate({ slug: collection.slug })}
                    className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-control text-meta font-bold text-accent-ink hover:underline hover:underline-offset-[0.4em]",
                        FOCUS_RING,
                    )}
                >
                    {t("seeAll")}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
            ) : null}
        </div>
    );
}

/**
 * A product shelf whose layout follows how many products it holds, so a row never ends half empty:
 * one is a pick card; two sit side by side; three are a row from `sm` (a swipeable row on phones);
 * four or more are a rail that may grow into the gutters. The stored `columns` is only a maximum.
 */
export function PostProductShelf({
    products,
    title,
    collection,
}: {
    products: readonly CardProduct[];
    title?: string;
    collection?: { slug: string; title: string };
}) {
    const t = useTranslations("bazaar.blog.body");
    const label = title ?? collection?.title ?? t("products");
    if (products.length === 1) {
        return (
            <section aria-label={label} className={BLOCK}>
                <ShelfTitle title={title} collection={collection} />
                <PostPick product={products[0]!} />
            </section>
        );
    }
    const tile = (product: CardProduct) => <PostProductTile product={product} sizes={TILE_SIZES} />;
    if (products.length >= 4) {
        return (
            <section aria-label={label} className={BLOCK} data-wide="">
                <ShelfTitle title={title} collection={collection} />
                <Rail label={label} itemClassName="w-[42%] sm:w-[30%] lg:w-[11.5rem] xl:w-[12.25rem]" className="gap-4 lg:gap-5">
                    {products.map((product, index) => (
                        <div key={`${product.id}-${index}`} className="h-full">
                            {tile(product)}
                        </div>
                    ))}
                </Rail>
            </section>
        );
    }
    return (
        <section aria-label={label} className={BLOCK}>
            <ShelfTitle title={title} collection={collection} />
            <ul
                className={cn(
                    "grid gap-x-4 gap-y-8",
                    products.length === 2
                        ? "grid-cols-2"
                        : "-mx-4 flex snap-x snap-mandatory scroll-px-4 overflow-x-auto overscroll-x-contain px-4 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0",
                )}
            >
                {products.map((product, index) => (
                    <li
                        key={`${product.id}-${index}`}
                        className={cn(products.length === 3 && "w-[44%] shrink-0 snap-start sm:w-auto")}
                    >
                        {tile(product)}
                    </li>
                ))}
            </ul>
        </section>
    );
}

const BUTTON_ALIGN: Record<ButtonAlign, string> = { start: "justify-start", center: "justify-center", end: "justify-end" };

export function PostButton({
    label,
    href,
    external,
    variant,
    align,
}: {
    label: string;
    href: string;
    external: boolean;
    variant: ButtonVariant;
    align: ButtonAlign;
}) {
    const classes = buttonClasses({ variant: variant === "secondary" ? "outline" : "primary", size: "lg" });
    const content = (
        <>
            {label}
            <ChevronForward className="size-4.5" />
        </>
    );
    return (
        <p className={cn(BLOCK, "flex", BUTTON_ALIGN[align])}>
            {external ? (
                <a href={href} target="_blank" rel="nofollow noopener" className={classes}>
                    {content}
                </a>
            ) : (
                <ShopLink href={href} className={classes}>
                    {content}
                </ShopLink>
            )}
        </p>
    );
}

/**
 * The table of contents where the writer put its marker: the collapsible list below `xl` (the
 * page's only table of contents there); from `xl` the side copy takes over and this one is hidden.
 */
export function PostInlineToc({ entries, title }: { entries: PostTocEntry[]; title?: string }) {
    return <PostTocDisclosure entries={entries} title={title} className={cn(BLOCK, "xl:hidden")} />;
}

/** The «بررسی» jump of the picks summary: an anchor to the pick's card. */
function JumpLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a
            href={href}
            className={cn(
                "inline-flex items-center gap-0.5 rounded-control text-meta font-bold text-accent-ink hover:underline hover:underline-offset-[0.4em]",
                FOCUS_RING,
            )}
        >
            {children}
            <ArrowDown aria-hidden="true" className="size-3.5" />
        </a>
    );
}

/**
 * «انتخاب‌های ما در یک نگاه»: the post's live picks summed up above the fold (rank, name, the note as
 * a one-line verdict, the price), each jumping to its card. Only with two picks or more.
 */
export function QuickPicks({ picks }: { picks: readonly { rank: number; id: string; product: CardProduct; note: string }[] }) {
    const t = useTranslations("bazaar.blog.body.pick");
    const locale = useLocale();
    if (picks.length < 2) return null;
    return (
        <aside aria-labelledby="quick-picks" className={cn(BLOCK, "rounded-card bg-surface p-5 ring-1 ring-divider lg:p-6")}>
            <p id="quick-picks" className="text-meta font-bold text-accent-ink">
                {t("summary")}
            </p>
            <ol className="mt-2 divide-y divide-divider">
                {picks.map((pick) => (
                    <li
                        key={pick.id}
                        className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3.5 last:pb-0"
                    >
                        <span
                            aria-hidden="true"
                            className="grid size-8 place-items-center rounded-full bg-accent-soft text-[0.9375rem] font-black text-accent-ink tabular-nums"
                        >
                            {formatNumber(pick.rank, locale)}
                        </span>
                        <div className="flex min-w-0 flex-col">
                            <span className="sr-only">
                                {pick.rank === 1 ? t("top") : t("rank", { ordinal: rankOrdinal(pick.rank, locale) })}:{" "}
                            </span>
                            <span className="line-clamp-1 text-[0.9375rem] leading-7 font-bold text-foreground">
                                <bdi>{pick.product.name ?? ""}</bdi>
                            </span>
                            <span className="line-clamp-1 text-meta text-muted-foreground">{pick.note}</span>
                        </div>
                        <div className="flex flex-col items-end gap-0.5">
                            <PriceBlock
                                effective={pick.product.effective_price}
                                regular={pick.product.regular_price}
                                onSale={false}
                                soldOut={isSoldOut(pick.product)}
                                size="sm"
                                layout="inline"
                                readable
                            />
                            <JumpLink href={`#${pick.id}`}>{t("review")}</JumpLink>
                        </div>
                    </li>
                ))}
            </ol>
        </aside>
    );
}
