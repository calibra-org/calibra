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
    ProductGridColumns,
} from "@raayti/composer/post";
import { logoUrl, providerBrand, providerName } from "@raayti/shared/provider-logos";
import { Info, Lightbulb, type LucideIcon, OctagonX, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import type { PostBodyGalleryItem, PostBodyImage, PostTocEntry } from "#/lib/content/post-body";
import { routes } from "#/lib/routes";

import { cn } from "../../lib/cn";
import { ProductCard } from "../../product/product-card";
import { Carousel } from "../../ui/carousel";
import { slideLabels } from "../../ui/carousel-labels";
import { ShopLink } from "../../ui/link";
import { buttonClasses, FOCUS_RING } from "../../ui/styles";

import { EmbedFacade } from "./embed-facade";
import { GalleryGrid } from "./gallery-grid";
import { PostImage } from "./post-image";

/**
 * The bazaar renderers of a post body's rich blocks (blog spec §6.8): pictures, callouts, video,
 * galleries, product blocks, buttons and the inline table of contents. Server components; the only
 * client islands are the picture (optimizer props), the video facade and the gallery's lightbox.
 */

/** `sizes` per picture width: the reading column is at most 68ch (~46rem). */
const IMAGE_SIZES: Record<PostImageSize, string> = {
    small: "(min-width: 768px) 248px, 100vw",
    medium: "(min-width: 768px) 496px, 100vw",
    full: "(min-width: 768px) 736px, 100vw",
};

const IMAGE_WIDTH: Record<PostImageSize, string> = { small: "md:w-1/3", medium: "md:w-2/3", full: "w-full" };
const IMAGE_ALIGN: Record<PostImageAlign, string> = { start: "me-auto", center: "mx-auto", end: "ms-auto" };

export function PostFigure({ image }: { image: PostBodyImage }) {
    return (
        <figure className={cn("my-7 flex flex-col gap-2", IMAGE_WIDTH[image.size], IMAGE_ALIGN[image.align])}>
            <PostImage
                src={image.url}
                alt={image.alt}
                width={image.width}
                height={image.height}
                sizes={IMAGE_SIZES[image.size]}
                priority={image.priority}
                className="rounded-card"
            />
            {image.caption ? (
                <figcaption className="text-center text-body-sm leading-6 text-muted-foreground">{image.caption}</figcaption>
            ) : null}
        </figure>
    );
}

const CALLOUT: Record<CalloutTone, { icon: LucideIcon; box: string; ink: string }> = {
    info: { icon: Info, box: "border-info bg-info-soft", ink: "text-info-ink" },
    tip: { icon: Lightbulb, box: "border-success bg-success-soft", ink: "text-success-ink" },
    warning: { icon: TriangleAlert, box: "border-warning bg-warning-soft", ink: "text-warning-ink" },
    danger: { icon: OctagonX, box: "border-danger bg-danger-soft", ink: "text-danger-ink" },
};

export function PostCallout({ tone, title, children }: { tone: CalloutTone; title?: string; children: ReactNode }) {
    const t = useTranslations("bazaar.blog.body.callout");
    const look = CALLOUT[tone];
    const Icon = look.icon;
    return (
        <aside role="note" data-tone={tone} className={cn("my-7 flex gap-3 rounded-card border-s-4 p-4", look.box)}>
            <Icon aria-hidden="true" className={cn("mt-1.5 size-5 shrink-0", look.ink)} />
            <div className="min-w-0 flex-1 [&>*:last-child]:mb-0 [&>p]:mb-2">
                <p className={cn("mb-1 text-body font-bold", look.ink)}>{title ?? t(tone)}</p>
                {children}
            </div>
        </aside>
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
        <figure className="my-7 flex flex-col gap-2">
            <div className="relative aspect-video overflow-hidden rounded-card bg-muted">
                <EmbedFacade
                    src={src}
                    title={caption ?? t("videoOn", { provider: name })}
                    caption={caption}
                    playLabel={t("playVideo")}
                    logoSrc={logo ? logoUrl(logo) : undefined}
                />
            </div>
            <figcaption className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-muted-foreground">
                <span>{caption}</span>
                <a
                    href={pageUrl}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    className={cn("rounded-control text-accent-ink underline underline-offset-4 hover:no-underline", FOCUS_RING)}
                >
                    {t("openOn", { provider: name })}
                </a>
            </figcaption>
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
    if (layout === "carousel") {
        return (
            <div className="my-7">
                <Carousel
                    label={t("gallery")}
                    labels={{
                        slide: titles,
                        pause: t("pause"),
                        play: t("play"),
                    }}
                    controls="below"
                    slideClassName="aspect-[3/2]"
                >
                    {items.map((item, index) => (
                        <figure
                            key={`${item.mediaId}-${index}`}
                            className="relative size-full overflow-hidden rounded-card bg-muted"
                        >
                            <PostImage
                                src={item.url}
                                alt={item.alt}
                                width={item.width}
                                height={item.height}
                                sizes="(min-width: 768px) 736px, 100vw"
                                className="size-full object-cover"
                            />
                            {item.caption ? (
                                <figcaption className="absolute inset-x-0 bottom-0 bg-surface px-3 py-2 text-body-sm text-muted-foreground">
                                    {item.caption}
                                </figcaption>
                            ) : null}
                        </figure>
                    ))}
                </Carousel>
            </div>
        );
    }
    return (
        <figure className="my-7" aria-label={t("gallery")}>
            <GalleryGrid
                items={items}
                columns={columns}
                zoomLabels={slideLabels(items.length, (index, count) => t("zoomImage", { index, count }), locale)}
                titles={titles}
            />
        </figure>
    );
}

export function PostProductCard({ product, layout, note }: { product: CardProduct; layout: ProductCardLayout; note?: string }) {
    return (
        <div className={cn("my-7 rounded-card border border-divider bg-surface p-3", layout === "compact" && "w-fit max-w-full")}>
            <ProductCard product={product} variant={layout === "compact" ? "compact" : "row"} showCountdown={false} />
            {note ? (
                <p className="mt-2 border-t border-divider pt-2 text-body-sm leading-6 text-muted-foreground">{note}</p>
            ) : null}
        </div>
    );
}

const GRID_COLUMNS: Record<ProductGridColumns, string> = {
    2: "grid-cols-2",
    3: "grid-cols-2 md:grid-cols-3",
    4: "grid-cols-2 md:grid-cols-4",
};

export function PostProductGrid({
    products,
    columns,
    title,
    collection,
}: {
    products: readonly CardProduct[];
    columns: ProductGridColumns;
    title?: string;
    collection?: { slug: string; title: string };
}) {
    const t = useTranslations("bazaar.blog.body");
    return (
        <section className="my-7 flex flex-col gap-3" aria-label={title ?? collection?.title}>
            {title || collection ? (
                <div className="flex items-baseline justify-between gap-3">
                    {title ? <h2 className="text-title-sm font-bold text-foreground">{title}</h2> : <span />}
                    {collection ? (
                        <ShopLink
                            href={routes.collection.generate({ slug: collection.slug })}
                            className={cn("rounded-control text-body-sm font-bold text-accent-ink", FOCUS_RING)}
                        >
                            {t("seeAll")}
                        </ShopLink>
                    ) : null}
                </div>
            ) : null}
            <ul className={cn("grid gap-2", GRID_COLUMNS[columns])}>
                {products.map((product, index) => (
                    <li
                        key={`${product.id}-${index}`}
                        className="relative overflow-hidden rounded-card border border-divider bg-surface"
                    >
                        <ProductCard product={product} variant="grid" showCountdown={false} />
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
    const classes = buttonClasses({ variant: variant === "secondary" ? "secondary" : "primary", size: "lg" });
    return (
        <p className={cn("my-7 flex", BUTTON_ALIGN[align])}>
            {external ? (
                <a href={href} target="_blank" rel="nofollow noopener" className={classes}>
                    {label}
                </a>
            ) : (
                <ShopLink href={href} className={classes}>
                    {label}
                </ShopLink>
            )}
        </p>
    );
}

/** The table of contents where the writer put its marker (the sticky side copy is the page's). */
export function PostInlineToc({ entries, title }: { entries: PostTocEntry[]; title?: string }) {
    const t = useTranslations("bazaar.blog.body");
    const label = title ?? t("toc");
    return (
        <nav aria-label={label} className="my-7 rounded-card border border-divider bg-surface p-4">
            <p className="mb-2 text-body-sm font-bold text-muted-foreground">{label}</p>
            <ol className="flex flex-col gap-0.5 text-body">
                {entries.map((entry) => (
                    <li key={entry.id} className={cn(entry.level === 3 && "ps-4")}>
                        <a
                            href={`#${entry.id}`}
                            className={cn(
                                "block rounded-control px-2 py-1.5 text-foreground transition-colors hover:bg-muted hover:text-accent-ink",
                                FOCUS_RING,
                            )}
                        >
                            {entry.text}
                        </a>
                    </li>
                ))}
            </ol>
        </nav>
    );
}
