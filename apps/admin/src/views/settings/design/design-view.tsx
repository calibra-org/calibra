"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import type { ReactNode } from "react";

import { CustomizeShopForm, type DesignPage } from "#/components/composer/customize-shop";
import { StatusBadge } from "#/components/StatusBadge";
import { Card } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { ArrowEnd, ExternalLink, FileText, ImageIcon, Info, Layers, Lock, Palette, Percent } from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type ComposerStatus, useComposerStatus } from "#/lib/queries/composer";
import { usePageCounts } from "#/lib/queries/pages";
import { type StorefrontTemplate, useStorefrontTemplates } from "#/lib/queries/storefront-templates";
import { routes } from "#/lib/routes";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";

import { draftState, monogram, olderVersionCount, shopHost } from "./design-model";
import { PageThumb, type PageThumbKind } from "./page-thumbs";

/**
 * Online store → Shop design (archetype A, `docs/detail-pages.md` §1.2): the hub for the shop's look.
 * Read top to bottom it answers, in order, "what does my shop look like" (the preview with the
 * shop's name, logo, brand colour and template), "what is live and what is waiting" (status, then
 * the latest versions), "where do I start" (one tile per page type, each opening the editor on that
 * page), "which template" (with the link to switch) and "what else shapes it" (deals, collections,
 * pages, media). Editing, publishing and rollback all happen in the editor on the shop; this page
 * only reads (`GET composer/status`, `storefront/templates`, `pages/counts`) and opens it.
 *
 * The preview is the template's screenshot inside a frame carrying the shop's own address, name and
 * logo: the admin cannot frame the shop (it answers `frame-ancestors 'self'`), and there is no
 * per-shop screenshot yet, so the caption says it is the template's sample.
 *
 * Below `xl` the aside dissolves (`contents`) and the cards take the reading order above.
 */
export function DesignView() {
    const status = useComposerStatus();
    const templates = useStorefrontTemplates();
    const current = templates.data?.templates.find((entry) => entry.is_current) ?? null;
    const composable = status.data?.composable ?? true;

    const shapers = (
        <>
            <TemplateCard template={current} loading={templates.isPending} className="order-5 xl:order-none" />
            <RelatedCard wide={composable} className="order-6 xl:order-none" />
        </>
    );

    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_auto_1fr] [&>*]:min-w-0">
            <PreviewCard status={status.data} template={current} className="order-1 xl:col-start-1 xl:row-start-1" />
            <div className="contents xl:col-start-2 xl:row-span-3 xl:row-start-1 xl:flex xl:flex-col xl:gap-4 xl:self-start">
                {composable ? (
                    <>
                        <StatusCard status={status} className="order-2 xl:order-none" />
                        <VersionsCard status={status.data} className="order-3 xl:order-none" />
                    </>
                ) : (
                    shapers
                )}
            </div>
            {composable ? (
                <>
                    <PageTiles status={status.data} className="order-4 xl:col-start-1 xl:row-start-2" />
                    <div className="contents xl:col-start-1 xl:row-start-3 xl:grid xl:grid-cols-[18rem_minmax(0,1fr)] xl:items-start xl:gap-4 [&>*]:min-w-0">
                        {shapers}
                    </div>
                </>
            ) : null}
        </div>
    );
}

/** The shop's logo, else its monogram on the brand colour. Decorative: the name is always beside it. */
function ShopMark({ look, size }: { look: NonNullable<ComposerStatus["look"]> | null | undefined; size: "sm" | "lg" }) {
    const box = size === "lg" ? "size-10 rounded-md text-heading" : "size-4 rounded-[3px] text-micro";
    if (look?.logo_url) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- the shop's logo from the media bucket; next/image remote patterns differ per tenant bucket
            <img src={look.logo_url} alt="" className={cn(box, "shrink-0 bg-card object-contain")} />
        );
    }
    return (
        <span
            aria-hidden="true"
            className={cn(
                box,
                "grid shrink-0 place-items-center font-semibold",
                look?.brand_color ? "text-on-swatch" : "bg-inset text-foreground",
            )}
            style={look?.brand_color ? { backgroundColor: look.brand_color } : undefined}
        >
            {monogram(look?.name ?? "")}
        </span>
    );
}

function PreviewCard({
    status,
    template,
    className,
}: {
    status: ComposerStatus | undefined;
    template: StorefrontTemplate | null;
    className?: string;
}) {
    const t = useTranslations("Composer.design");
    const shop = useShopInfo();
    const host = shopHost(shop?.storefrontUrl);
    const look = status?.look ?? null;
    const name = look?.name || shop?.name || "";
    const composable = status?.composable ?? true;

    return (
        <section
            aria-labelledby="design-preview-title"
            className={cn("overflow-hidden rounded-lg border border-border bg-card text-card-foreground", className)}
            data-testid="design-preview"
        >
            <h2 id="design-preview-title" className="sr-only">
                {t("preview.title")}
            </h2>
            <div className="bg-inset p-3 sm:p-5">
                <figure className="mx-auto max-w-[56rem] overflow-hidden rounded-md border border-border bg-card">
                    <div className="flex h-9 items-center gap-2 border-border-subtle border-b px-3">
                        <ShopMark look={look ?? { name, tagline: "", brand_color: "", logo_url: null }} size="sm" />
                        <span className="min-w-0 truncate font-medium text-meta">{name}</span>
                        {host ? (
                            <span className="ms-auto flex h-6 min-w-0 max-w-[60%] items-center gap-1.5 rounded-full bg-inset px-2.5 text-meta text-muted-foreground">
                                <Lock className="size-3 shrink-0" aria-hidden="true" />
                                <bdi dir="ltr" className="truncate">
                                    {host}
                                </bdi>
                            </span>
                        ) : null}
                    </div>
                    <div className="relative aspect-[16/9] w-full bg-inset">
                        {template ? (
                            <Image
                                src={template.preview_image}
                                alt={t("preview.alt", { template: template.name })}
                                fill
                                loading="eager"
                                fetchPriority="high"
                                sizes="(min-width: 1280px) 56rem, 100vw"
                                className="object-cover object-top"
                            />
                        ) : (
                            <Skeleton className="absolute inset-0 rounded-none" />
                        )}
                    </div>
                </figure>
            </div>
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-6 sm:px-5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    {status === undefined ? (
                        <Skeleton className="size-10 rounded-md" />
                    ) : (
                        <ShopMark look={look ?? { name, tagline: "", brand_color: "", logo_url: null }} size="lg" />
                    )}
                    <div className="flex min-w-0 flex-col">
                        <span className="truncate font-semibold text-foreground-heading text-heading">{name}</span>
                        <span className="truncate text-muted-foreground text-ui">{look?.tagline || t("preview.noTagline")}</span>
                    </div>
                </div>
                <dl className="flex shrink-0 items-start gap-6 text-ui">
                    {look ? (
                        <div className="flex flex-col gap-1">
                            <dt className="text-meta text-muted-foreground">{t("preview.brandColor")}</dt>
                            <dd className="flex h-5 items-center">
                                <span
                                    className="size-5 rounded-full border border-border"
                                    style={{ backgroundColor: look.brand_color }}
                                    title={look.brand_color}
                                    aria-hidden="true"
                                />
                                <span className="sr-only">{look.brand_color}</span>
                            </dd>
                        </div>
                    ) : null}
                    <div className="flex flex-col gap-1">
                        <dt className="text-meta text-muted-foreground">{t("preview.template")}</dt>
                        <dd className="font-medium">{template?.name ?? <Skeleton className="h-4 w-16" />}</dd>
                    </div>
                </dl>
            </div>
            {composable ? (
                <p className="flex items-start gap-2 border-border-subtle border-t px-4 py-3 text-meta text-muted-foreground sm:px-5">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
                    {t("preview.caption", { template: template?.name ?? "" })}
                </p>
            ) : (
                <div
                    role="note"
                    className="mx-4 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-info-border bg-info-subtle px-3 py-2.5 text-foreground text-ui sm:mx-5"
                    data-testid="design-not-composable"
                >
                    <Info className="size-4 shrink-0 text-info" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{t("notComposable", { template: template?.name ?? "" })}</span>
                    <Link href={routes.templates.generate()} className="font-medium text-link hover:underline">
                        {t("chooseTemplate")}
                    </Link>
                </div>
            )}
        </section>
    );
}

/** One fact of the status card: a label column and its value lines. */
function StatusRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="flex flex-col gap-1 text-ui">{children}</dd>
        </div>
    );
}

/** "{when} · {who}" for a person-stamped event; the name only when the API knows it. */
function useStamp() {
    const locale = useLocale() as Locale;
    return (iso: string, person: { name: string } | null | undefined) =>
        person?.name ? `${formatRelativeTime(iso, locale)} · ${person.name}` : formatRelativeTime(iso, locale);
}

function StatusCard({ status, className }: { status: ReturnType<typeof useComposerStatus>; className?: string }) {
    const t = useTranslations("Composer.design");
    const locale = useLocale() as Locale;
    const stamp = useStamp();
    const data = status.data;

    if (status.isError) {
        return (
            <Card title={t("status.title")} className={className} data-testid="design-status-card">
                <p className="text-danger text-ui">{t("loadFailed")}</p>
            </Card>
        );
    }

    return (
        <Card title={t("status.title")} isLoading={data === undefined} className={className} data-testid="design-status-card">
            {data ? (
                <>
                    <dl className="flex flex-col divide-y divide-border-subtle">
                        <StatusRow label={t("status.live")}>
                            {data.published ? (
                                <>
                                    <span className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-body text-foreground-heading">
                                            {t("version", { number: formatNumber(data.published.number, locale) })}
                                        </span>
                                        <StatusBadge tone="success">{t("status.onShop")}</StatusBadge>
                                    </span>
                                    <span className="text-muted-foreground">
                                        {stamp(data.published.published_at, data.published.published_by)}
                                    </span>
                                </>
                            ) : (
                                <>
                                    <span className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-body text-foreground-heading">
                                            {t("status.defaultLayout")}
                                        </span>
                                        <StatusBadge tone="info">{t("status.neverPublishedPill")}</StatusBadge>
                                    </span>
                                    <span className="text-muted-foreground">{t("neverPublished")}</span>
                                </>
                            )}
                        </StatusRow>
                        <StatusRow label={t("status.draft")}>
                            <DraftLine status={data} />
                            {data.draft_updated_at !== null ? (
                                <span className="text-muted-foreground">
                                    {t("status.lastEdit", { stamp: stamp(data.draft_updated_at, data.draft_updated_by) })}
                                </span>
                            ) : null}
                        </StatusRow>
                        {data.editing ? (
                            <StatusRow label={t("status.editingNow")}>
                                <span className="flex items-center gap-2" data-testid="design-editing-now">
                                    <span className="relative flex size-2 shrink-0" aria-hidden="true">
                                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-info-dot opacity-60 motion-reduce:animate-none" />
                                        <span className="relative inline-flex size-2 rounded-full bg-info-dot" />
                                    </span>
                                    {data.editing.by?.name
                                        ? t("status.editingBy", {
                                              name: data.editing.by.name,
                                              when: formatRelativeTime(data.editing.since, locale),
                                          })
                                        : t("status.editingSomeone", { when: formatRelativeTime(data.editing.since, locale) })}
                                </span>
                            </StatusRow>
                        ) : null}
                    </dl>
                    <p className="mt-3 text-meta text-muted-foreground">{t("status.publishHint")}</p>
                </>
            ) : null}
        </Card>
    );
}

function DraftLine({ status }: { status: ComposerStatus }) {
    const t = useTranslations("Composer.design");
    switch (draftState(status)) {
        case "unpublished":
            return (
                <span>
                    <StatusBadge tone="warning">{t("unpublished")}</StatusBadge>
                </span>
            );
        case "pristine":
            return <span>{t("status.pristine")}</span>;
        default:
            return <span>{t("upToDate")}</span>;
    }
}

function VersionsCard({ status, className }: { status: ComposerStatus | undefined; className?: string }) {
    const t = useTranslations("Composer.design");
    const locale = useLocale() as Locale;
    const stamp = useStamp();
    const older = status ? olderVersionCount(status) : 0;

    return (
        <Card
            title={t("versions.title")}
            action={
                status && status.version_count > 0 ? (
                    <span className="inline-flex h-4.5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
                        {formatNumber(status.version_count, locale)}
                    </span>
                ) : undefined
            }
            isLoading={status === undefined}
            className={className}
            data-testid="design-versions-card"
        >
            {status && status.recent_versions.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("versions.empty")}</p>
            ) : null}
            {status && status.recent_versions.length > 0 ? (
                <>
                    <ol className="flex flex-col divide-y divide-border-subtle">
                        {status.recent_versions.map((version) => (
                            <li key={version.id} className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0">
                                <span className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium text-ui">
                                        {t("version", { number: formatNumber(version.number, locale) })}
                                    </span>
                                    {version.is_current ? (
                                        <StatusBadge tone="success">{t("versions.current")}</StatusBadge>
                                    ) : null}
                                    {version.source === "restore" ? (
                                        <span className="inline-flex h-5 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                                            {t("versions.restore")}
                                        </span>
                                    ) : null}
                                </span>
                                <span className="text-meta text-muted-foreground">
                                    {stamp(version.published_at, version.published_by)}
                                </span>
                                {version.note ? (
                                    <span className="truncate text-meta text-muted-foreground" title={version.note}>
                                        «{version.note}»
                                    </span>
                                ) : null}
                            </li>
                        ))}
                    </ol>
                    <p className="mt-3 text-meta text-muted-foreground">
                        {older > 0 ? t("versions.olderInEditor", { count: older }) : t("versions.rollbackInEditor")}
                    </p>
                </>
            ) : null}
        </Card>
    );
}

interface TileSpec {
    kind: PageThumbKind;
    title: string;
    meta: string | null;
}

function PageTiles({ status, className }: { status: ComposerStatus | undefined; className?: string }) {
    const t = useTranslations("Composer");
    const counts = usePageCounts();
    const brand = status?.look?.brand_color ?? null;
    const sections = (page: keyof NonNullable<ComposerStatus["page_sections"]>) => {
        const count = status?.page_sections?.[page];
        return count === undefined ? null : t("design.tiles.sections", { count });
    };
    const fixed: (TileSpec & { kind: DesignPage })[] = [
        { kind: "home", title: t("pages.home"), meta: sections("home") },
        { kind: "product", title: t("pages.product"), meta: sections("product") },
        { kind: "listing", title: t("pages.listing"), meta: sections("listing") },
    ];
    const pagesMeta = counts.data === undefined ? null : t("design.tiles.pagesCount", { count: counts.data.all });

    return (
        <section aria-labelledby="design-pages-title" className={cn("flex flex-col gap-3", className)} data-testid="design-pages">
            <div className="flex flex-col gap-0.5">
                <h2 id="design-pages-title" className="font-semibold text-body text-foreground-heading">
                    {t("design.tiles.title")}
                </h2>
                <p className="text-muted-foreground text-ui">{t("design.tiles.description")}</p>
            </div>
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {fixed.map((tile) => (
                    <li key={tile.kind} className="flex">
                        <CustomizeShopForm page={tile.kind} className="flex w-full">
                            <button type="submit" className={TILE_CLASS} data-testid={`design-tile-${tile.kind}`}>
                                <TileBody
                                    tile={tile}
                                    brand={brand}
                                    trailing={<ExternalLink className="size-3.5" aria-hidden="true" />}
                                />
                                <span className="sr-only">{` (${t("design.opensInNewTab")})`}</span>
                            </button>
                        </CustomizeShopForm>
                    </li>
                ))}
                <li className="flex">
                    <Link href={routes.pages.list.generate()} className={TILE_CLASS} data-testid="design-tile-content">
                        <TileBody
                            tile={{ kind: "content", title: t("design.tiles.content"), meta: pagesMeta }}
                            brand={brand}
                            trailing={<ArrowEnd className="size-3.5" aria-hidden="true" />}
                        />
                    </Link>
                </li>
            </ul>
        </section>
    );
}

const TILE_CLASS = cn(
    "group flex w-full flex-col overflow-hidden rounded-lg border border-border bg-card text-start text-card-foreground outline-none",
    "transition-[border-color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none",
    "hover:border-border-strong hover:ring-3 hover:ring-ring/15 active:scale-[0.99] motion-reduce:active:scale-100",
    "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
);

function TileBody({ tile, brand, trailing }: { tile: TileSpec; brand: string | null; trailing: ReactNode }) {
    return (
        <>
            <span className="block overflow-hidden border-border-subtle border-b bg-inset p-3 transition-colors duration-150 group-hover:bg-accent">
                <span className="block origin-center transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100">
                    <PageThumb kind={tile.kind} brand={brand} />
                </span>
            </span>
            <span className="flex flex-1 items-start gap-2 p-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium text-ui transition-colors duration-150 group-hover:text-link">
                        {tile.title}
                    </span>
                    <span className="truncate text-meta text-muted-foreground">
                        {tile.meta ?? <Skeleton className="mt-1 h-3 w-12" />}
                    </span>
                </span>
                <span className="mt-0.5 text-faint transition-[color,translate] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-link motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 rtl:group-hover:-translate-x-0.5">
                    {trailing}
                </span>
            </span>
        </>
    );
}

function TemplateCard({
    template,
    loading,
    className,
}: {
    template: StorefrontTemplate | null;
    loading: boolean;
    className?: string;
}) {
    const t = useTranslations("Composer.design");
    return (
        <Card
            title={t("template.title")}
            action={
                <Link
                    href={routes.templates.generate()}
                    className="font-medium text-link text-ui hover:underline"
                    data-testid="design-change-template"
                >
                    {t("template.change")}
                </Link>
            }
            isLoading={loading}
            className={className}
            data-testid="design-template-card"
        >
            {template ? (
                <div className="flex items-center gap-3">
                    <span className="relative aspect-[8/5] w-20 shrink-0 overflow-hidden rounded-sm border border-border-subtle bg-inset">
                        <Image src={template.preview_image} alt="" fill sizes="5rem" className="object-cover object-top" />
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                        <span className="truncate font-medium text-ui">{template.name}</span>
                        <span className="inline-flex h-5 items-center self-start rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                            {template.composable ? t("template.composable") : t("template.fixedLayout")}
                        </span>
                    </span>
                </div>
            ) : null}
        </Card>
    );
}

const RELATED = [
    { key: "pages", href: routes.pages.list.generate(), icon: FileText },
    { key: "deals", href: routes.marketing.deals.generate(), icon: Percent },
    { key: "collections", href: routes.marketing.collections.generate(), icon: Layers },
    { key: "media", href: routes.media.library.generate(undefined, { group: "design" }), icon: ImageIcon },
] as const;

/** `wide`: it sits in the main column (beside the template card), so the links take two columns there. */
function RelatedCard({ wide, className }: { wide: boolean; className?: string }) {
    const t = useTranslations("Composer.design.related");
    return (
        <Card title={t("title")} className={className} data-testid="design-related-card">
            <ul className={cn("-mx-2 grid grid-cols-1 gap-x-4", wide && "sm:grid-cols-2")}>
                {RELATED.map(({ key, href, icon: Icon }) => (
                    <li key={key}>
                        <Link
                            href={href}
                            className="group flex items-start gap-3 rounded-md px-2 py-2 outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
                        >
                            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-inset transition-colors duration-150 group-hover:bg-accent-subtle">
                                <Icon
                                    className="size-4 text-muted-foreground transition-colors duration-150 group-hover:text-link"
                                    aria-hidden="true"
                                />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="font-medium text-ui transition-colors duration-150 group-hover:text-link">
                                    {t(`${key}.label`)}
                                </span>
                                <span className="text-meta text-muted-foreground">{t(`${key}.hint`)}</span>
                            </span>
                            <ArrowEnd
                                className="mt-1.5 size-3.5 shrink-0 text-faint transition-[color,translate] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-link motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 rtl:group-hover:-translate-x-0.5"
                                aria-hidden="true"
                            />
                        </Link>
                    </li>
                ))}
            </ul>
            <p className="mt-3 flex items-start gap-2 text-meta text-muted-foreground">
                <Palette className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
                {t("themeHint")}
            </p>
        </Card>
    );
}
