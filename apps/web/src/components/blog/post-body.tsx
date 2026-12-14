import type { CalloutTone, PostDocument, PostImageAlign, PostImageSize, ProductGridColumns } from "@raayti/composer/post";
import { type LinkEntities, resolveHref } from "@raayti/links";
import { cn } from "@raayti/shared";
import { providerName } from "@raayti/shared/provider-logos";
import { ExternalLink, Info, Lightbulb, type LucideIcon, OctagonX, Play, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";

import { ProductCard } from "#/components/product/product-card";
import type { ResolvedRefs } from "#/composer/runtime/types";
import { PostBody, type PostBodyClasses, type PostProducts } from "#/lib/content/post-body";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/**
 * A post body on the default template (blog spec §6.8), pure Tailwind with hand-written parts: the
 * shared walker (`lib/content/post-body.ts`) with this tree's prose classes. Simpler than bazaar on
 * purpose: a video is a link card to the provider's page (no player), a gallery a plain grid, a
 * product block the default product card.
 */

const CLASSES = (locale: string): PostBodyClasses => ({
    root: "mx-auto w-full max-w-[68ch] leading-8 text-foreground",
    p: "mb-5 last:mb-0",
    h2: "group mt-10 mb-3 scroll-mt-24 text-2xl font-extrabold first:mt-0",
    h3: "group mt-8 mb-2 scroll-mt-24 text-xl font-bold first:mt-0",
    h4: "mt-6 mb-2 text-lg font-bold",
    anchor: "ms-2 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
    ul: "mb-5 list-disc space-y-1.5 ps-6",
    ol: cn("mb-5 space-y-1.5 ps-6", locale === "fa" ? "list-[persian]" : "list-decimal"),
    li: "ps-1 [&>p]:mb-1.5 [&>p:last-child]:mb-0",
    quote: "my-7 border-s-4 border-accent ps-5 text-lg font-medium [&>p]:mb-2",
    cite: "mt-2 text-sm font-normal text-muted-foreground",
    hr: "my-10 border-border",
    codeBlock: "my-6 overflow-hidden rounded-xl border border-border bg-muted text-start",
    codeLabel: "border-b border-border px-4 py-1.5 font-mono text-xs text-muted-foreground",
    pre: "overflow-x-auto p-4 font-mono text-sm leading-6 whitespace-pre [tab-size:4] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
    code: "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]",
    tableWrap: "my-6 overflow-x-auto rounded-xl border border-border",
    table: "w-full border-collapse text-sm",
    th: "border-b border-border bg-muted px-3 py-2 text-start font-bold [&>p]:mb-0",
    td: "border-b border-border px-3 py-2 align-top [&>p]:mb-1 [&>p:last-child]:mb-0",
    link: "font-medium text-accent-ink underline underline-offset-4 hover:no-underline",
    strong: "font-bold",
    alignCenter: "text-center",
    alignEnd: "text-end",
});

const IMAGE_SIZES: Record<PostImageSize, string> = {
    small: "(min-width: 768px) 248px, 100vw",
    medium: "(min-width: 768px) 496px, 100vw",
    full: "(min-width: 768px) 736px, 100vw",
};
const IMAGE_WIDTH: Record<PostImageSize, string> = { small: "md:w-1/3", medium: "md:w-2/3", full: "w-full" };
const IMAGE_ALIGN: Record<PostImageAlign, string> = { start: "me-auto", center: "mx-auto", end: "ms-auto" };

const CALLOUT: Record<CalloutTone, { icon: LucideIcon; box: string; ink: string }> = {
    info: { icon: Info, box: "border-info bg-info-soft", ink: "text-info-ink" },
    tip: { icon: Lightbulb, box: "border-success bg-success-soft", ink: "text-success-ink" },
    warning: { icon: TriangleAlert, box: "border-warning bg-warning-soft", ink: "text-warning-ink" },
    danger: { icon: OctagonX, box: "border-danger bg-danger-soft", ink: "text-danger-ink" },
};

const GRID_COLUMNS: Record<ProductGridColumns, string> = {
    2: "grid-cols-2",
    3: "grid-cols-2 md:grid-cols-3",
    4: "grid-cols-2 md:grid-cols-4",
};

const BUTTON_ALIGN = { start: "justify-start", center: "justify-center", end: "justify-end" } as const;

export function DefaultPostBody({
    doc,
    refs,
    products,
    locale,
    eagerImage,
    anchorPrefix = "",
}: {
    doc: PostDocument;
    refs: ResolvedRefs;
    products: PostProducts<Product>;
    locale: string;
    /** `false` under a cover: the cover keeps the priority, the body loads no image eagerly. */
    eagerImage: boolean;
    anchorPrefix?: string;
}) {
    const t = useTranslations("Blog.body");
    const uiLocale = useLocale();
    const hrefOf = (raw: Parameters<typeof resolveHref>[0]) =>
        resolveHref(raw, { template: "default", entities: refs.links as LinkEntities });
    return (
        <PostBody<Product>
            doc={doc}
            refs={refs}
            products={products}
            locale={locale}
            eagerImage={eagerImage}
            classes={CLASSES(locale)}
            anchorPrefix={anchorPrefix}
            tableLabel={t("table")}
            anchorLabel={(heading) => t("anchor", { heading })}
            hrefOf={hrefOf}
            renderLink={({ href, external, className, children, key }) =>
                external ? (
                    <a key={key} href={href} target="_blank" rel="nofollow noopener" className={className}>
                        {children}
                    </a>
                ) : (
                    <Link key={key} href={href} className={className}>
                        {children}
                    </Link>
                )
            }
            renderImage={({ image, key }) => (
                <figure key={key} className={cn("my-7 flex flex-col gap-2", IMAGE_WIDTH[image.size], IMAGE_ALIGN[image.align])}>
                    <Image
                        src={image.url}
                        alt={image.alt}
                        width={image.width ?? 1200}
                        height={image.height ?? 800}
                        sizes={IMAGE_SIZES[image.size]}
                        priority={image.priority}
                        className="h-auto w-full rounded-xl"
                    />
                    {image.caption ? (
                        <figcaption className="text-center text-sm text-muted-foreground">{image.caption}</figcaption>
                    ) : null}
                </figure>
            )}
            renderCallout={({ tone, title, children, key }) => {
                const look = CALLOUT[tone];
                const Icon = look.icon;
                return (
                    <aside
                        key={key}
                        role="note"
                        data-tone={tone}
                        className={cn("my-7 flex gap-3 rounded-xl border-s-4 p-4", look.box)}
                    >
                        <Icon aria-hidden="true" className={cn("mt-1.5 size-5 shrink-0", look.ink)} />
                        <div className="min-w-0 flex-1 [&>*:last-child]:mb-0 [&>p]:mb-2">
                            <p className={cn("mb-1 font-bold", look.ink)}>{title ?? t(`callout.${tone}`)}</p>
                            {children}
                        </div>
                    </aside>
                );
            }}
            renderEmbed={({ provider, pageUrl, caption, key }) => {
                const name = providerName(provider, uiLocale) ?? provider;
                return (
                    <a
                        key={key}
                        href={pageUrl}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        className="my-7 flex items-center gap-4 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong"
                    >
                        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
                            <Play aria-hidden="true" className="size-5 fill-current" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-bold text-foreground">{caption ?? t("videoOn", { provider: name })}</span>
                            <span className="text-sm text-muted-foreground">{t("watchOn", { provider: name })}</span>
                        </span>
                        <ExternalLink aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    </a>
                );
            }}
            renderGallery={({ items, columns, key }) => (
                <ul key={key} className={cn("my-7 grid grid-cols-2 gap-2", columns === 3 && "md:grid-cols-3")}>
                    {items.map((item, index) => (
                        <li key={`${item.mediaId}-${index}`}>
                            <figure className="flex flex-col gap-1">
                                <div className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                                    <Image
                                        src={item.url}
                                        alt={item.alt}
                                        fill
                                        sizes="(min-width: 768px) 240px, 50vw"
                                        className="object-cover"
                                    />
                                </div>
                                {item.caption ? (
                                    <figcaption className="text-xs text-muted-foreground">{item.caption}</figcaption>
                                ) : null}
                            </figure>
                        </li>
                    ))}
                </ul>
            )}
            renderProductCard={({ product, note, key }) => (
                <div key={key} className="my-7 flex max-w-xs flex-col gap-2">
                    <ProductCard product={product} />
                    {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
                </div>
            )}
            renderProductGrid={({ products: list, columns, title, collection, key }) => (
                <section key={key} className="my-7 flex flex-col gap-3" aria-label={title ?? collection?.title}>
                    {title || collection ? (
                        <div className="flex items-baseline justify-between gap-3">
                            {title ? <h2 className="text-lg font-bold">{title}</h2> : <span />}
                            {collection ? (
                                <Link
                                    href={routes.collection.generate({ slug: collection.slug })}
                                    className="text-sm font-bold text-accent-ink"
                                >
                                    {t("seeAll")}
                                </Link>
                            ) : null}
                        </div>
                    ) : null}
                    <ul className={cn("grid gap-3", GRID_COLUMNS[columns])}>
                        {list.map((product, index) => (
                            <li key={`${product.id}-${index}`}>
                                <ProductCard product={product} />
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            renderButton={({ label, href, external, variant, align, key }) => {
                const classes = cn(
                    "inline-flex h-12 items-center justify-center rounded-xl px-6 font-bold transition-colors",
                    variant === "secondary"
                        ? "bg-accent-soft text-accent-ink hover:bg-muted"
                        : "bg-accent text-accent-foreground hover:bg-accent-hover",
                );
                return (
                    <p key={key} className={cn("my-7 flex", BUTTON_ALIGN[align])}>
                        {external ? (
                            <a href={href} target="_blank" rel="nofollow noopener" className={classes}>
                                {label}
                            </a>
                        ) : (
                            <Link href={href} className={classes}>
                                {label}
                            </Link>
                        )}
                    </p>
                );
            }}
            renderToc={({ entries, title, key }) => (
                <nav key={key} aria-label={title ?? t("toc")} className="my-7 rounded-xl border border-border p-4">
                    <p className="mb-2 text-sm font-bold text-muted-foreground">{title ?? t("toc")}</p>
                    <ol className="flex flex-col gap-1">
                        {entries.map((entry) => (
                            <li key={entry.id} className={cn(entry.level === 3 && "ps-4")}>
                                <a href={`#${entry.id}`} className="text-accent-ink hover:underline">
                                    {entry.text}
                                </a>
                            </li>
                        ))}
                    </ol>
                </nav>
            )}
        />
    );
}
