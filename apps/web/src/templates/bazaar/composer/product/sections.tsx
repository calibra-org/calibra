import type { IconItem, SectionInstance } from "@calibra/composer";
import { Layers, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { editable } from "#/composer/runtime/render-zone";
import { formatNumber } from "#/lib/format";

import { PDP_SECTIONS } from "../../lib/pdp";
import { ReviewList, ReviewSummary } from "../../pdp/reviews";
import { SpecsTable } from "../../pdp/specs-table";
import { ProductRail } from "../../product/product-rail";
import { RecentlyViewedRail } from "../../product/recently-viewed-rail";
import { Expandable } from "../../ui/expandable";
import { Separator } from "../../ui/layout";

import {
    BadgesBlock,
    CollectionRail,
    type CollectionBlockData,
    emptyBlock,
    loadCollectionBlock,
    localText,
    TextBlock,
    TrustBlock,
} from "./blocks";
import type { ProductContext, ProductRenderer } from "./context";

/**
 * The product page's blocks as Composer renderers. With the default composition they render the
 * hand-written product page exactly: the description, specifications and reviews in the details
 * column (a band before every block but the first), then the related, same-brand and recently
 * viewed rails (a band before each rail that has products). A block with nothing to show for the
 * current product renders nothing for shoppers and a placeholder in the editor's frame.
 */

/** How tall the clamped description is per `collapsed_height` (`medium` is the classic page's). */
const DESCRIPTION_HEIGHTS: Record<string, string> = { short: "7rem", medium: "11rem", tall: "18rem" };

/** The classic details band: before every details block except the zone's first. */
function DetailsBand({ section, zone }: { section: SectionInstance; zone: readonly SectionInstance[] }) {
    return zone[0]?.id === section.id ? null : <Separator variant="band" className="my-0" />;
}

/** The section wrapper the details blocks share (anchor offset under the sticky tabs, desktop rule). */
function DetailsSection({
    id,
    first,
    labelledBy,
    label,
    children,
}: {
    id?: string;
    first: boolean;
    labelledBy?: string;
    label?: string;
    children: ReactNode;
}) {
    return (
        <section
            id={id}
            aria-labelledby={labelledBy}
            aria-label={label}
            className={first ? "scroll-mt-32 py-4 lg:py-6" : "scroll-mt-32 py-4 lg:border-t lg:border-divider lg:py-6"}
        >
            {children}
        </section>
    );
}

const DETAILS_ONLY = new Set(["bazaar.pdp_description", "bazaar.pdp_specs", "bazaar.pdp_reviews"]);

const isFirst = (section: SectionInstance, zone: readonly SectionInstance[]) => zone[0]?.id === section.id;

function Description({ section, context, zone }: { section: SectionInstance; context: ProductContext; zone: SectionInstance[] }) {
    const t = useTranslations("bazaar.pdp");
    const html = context.shell.data.model.descriptionHtml;
    if (!html) return emptyBlock(context, "pdp_description", "noData");
    const height = DESCRIPTION_HEIGHTS[String(section.settings.collapsed_height)] ?? DESCRIPTION_HEIGHTS.medium;
    return (
        <>
            <DetailsBand section={section} zone={zone} />
            <DetailsSection id={PDP_SECTIONS.intro} labelledBy="bz-intro" first={isFirst(section, zone)}>
                <h2 id="bz-intro" className="mb-3 text-title-sm font-bold text-foreground lg:text-title">
                    {t("introduction")}
                </h2>
                <Expandable moreLabel={t("readMore")} lessLabel={t("readLess")} collapsedHeight={height}>
                    {/* oxlint-disable-next-line react/no-danger -- operator HTML passed through the server-side allowlist sanitizer (lib/sanitize-html.ts) */}
                    <div className="bz-rich-text" dangerouslySetInnerHTML={{ __html: html }} />
                </Expandable>
            </DetailsSection>
        </>
    );
}

function Specs({ section, context, zone }: { section: SectionInstance; context: ProductContext; zone: SectionInstance[] }) {
    const tp = useTranslations("product");
    const { model } = context.shell.data;
    if (model.specCount === 0) return emptyBlock(context, "pdp_specs", "noData");
    return (
        <>
            <DetailsBand section={section} zone={zone} />
            <DetailsSection id={PDP_SECTIONS.specs} labelledBy="bz-specs" first={isFirst(section, zone)}>
                <h2
                    id="bz-specs"
                    {...editable(context, section.id, "title")}
                    className="mb-3 text-title-sm font-bold text-foreground lg:text-title"
                >
                    {localText(section.settings.title, context.locale) ?? tp("specs")}
                </h2>
                <SpecsTable groups={model.specGroups} total={model.specCount} />
            </DetailsSection>
        </>
    );
}

function Reviews({ section, context, zone }: { section: SectionInstance; context: ProductContext; zone: SectionInstance[] }) {
    const t = useTranslations("bazaar.pdp");
    const tr = useTranslations("reviews");
    const locale = useLocale();
    const { model } = context.shell.data;
    const { stats } = model;
    return (
        <>
            <DetailsBand section={section} zone={zone} />
            <DetailsSection id={PDP_SECTIONS.reviews} labelledBy="bz-reviews" first={isFirst(section, zone)}>
                <h2
                    id="bz-reviews"
                    className="mb-4 flex items-baseline gap-2 text-title-sm font-bold text-foreground lg:text-title"
                >
                    <span {...editable(context, section.id, "title")}>
                        {localText(section.settings.title, context.locale) ?? tr("title")}
                    </span>
                    {stats.count > 0 ? (
                        <span className="text-body-sm font-medium text-muted-foreground">
                            {t("reviewsCount", { count: stats.count, formatted: formatNumber(stats.count, locale) })}
                        </span>
                    ) : null}
                </h2>
                <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
                    <ReviewSummary
                        stats={stats}
                        author={context.shell.author}
                        className="lg:sticky lg:top-[calc(var(--sticky-top)+4rem)] lg:w-64 lg:shrink-0 lg:self-start"
                    />
                    <div className="min-w-0 flex-1">
                        <ReviewList reviews={model.reviews} stats={stats} author={context.shell.author} />
                    </div>
                </div>
            </DetailsSection>
        </>
    );
}

/** A details-column wrapper for the new blocks (badges, note, trust): the band, then the block. */
function DetailsBlock({
    section,
    zone,
    children,
}: {
    section: SectionInstance;
    zone: readonly SectionInstance[];
    children: ReactNode;
}) {
    return (
        <>
            <DetailsBand section={section} zone={zone} />
            <div className={isFirst(section, zone) ? "py-4 lg:py-6" : "py-4 lg:border-t lg:border-divider lg:py-6"}>
                {children}
            </div>
        </>
    );
}

/** A rail with its band (only when it has something to show, exactly like the classic page). */
function RailBlock({ children }: { children: ReactNode }) {
    return (
        <>
            <Separator variant="band" className="my-0" />
            {children}
        </>
    );
}

function Trust({ section, context, zone }: { section: SectionInstance; context: ProductContext; zone: SectionInstance[] }) {
    const t = useTranslations("bazaar.pdp");
    const title = localText(section.settings.title, context.locale) ?? t("trustTitle");
    const block = <TrustBlock context={context} section={section} title={title} />;
    /** Description, specs and reviews are required and live only in `details`: without them this is the rails zone. */
    if (!zone.some((s) => DETAILS_ONLY.has(s.type))) return <RailBlock>{block}</RailBlock>;
    return (
        <DetailsBlock section={section} zone={zone}>
            {block}
        </DetailsBlock>
    );
}

const relatedLimit = (settings: Record<string, unknown>) => (typeof settings.count === "number" ? settings.count : 12);

export const PRODUCT_RENDERERS: Record<string, ProductRenderer> = {
    "bazaar.pdp_description": {
        Component: ({ section, context, zone }) => <Description section={section} context={context} zone={zone} />,
    },
    "bazaar.pdp_specs": {
        Component: ({ section, context, zone }) => <Specs section={section} context={context} zone={zone} />,
    },
    "bazaar.pdp_reviews": {
        Component: ({ section, context, zone }) => <Reviews section={section} context={context} zone={zone} />,
    },
    "bazaar.pdp_trust": {
        Component: ({ section, context, zone }) => <Trust section={section} context={context} zone={zone} />,
    },
    "bazaar.pdp_badges": {
        Component: ({ section, context, zone }) => {
            const items = ((section.settings.items as IconItem[] | undefined) ?? []).filter((item) =>
                localText(item.title, context.locale),
            );
            if (items.length === 0) return emptyBlock(context, "pdp_badges");
            return (
                <DetailsBlock section={section} zone={zone}>
                    <BadgesBlock
                        context={context}
                        section={section}
                        title={localText(section.settings.title, context.locale)}
                        items={items}
                    />
                </DetailsBlock>
            );
        },
    },
    "bazaar.pdp_note": {
        Component: ({ section, context, zone }) => {
            const title = localText(section.settings.title, context.locale);
            const body = localText(section.settings.body, context.locale);
            if (!body) return emptyBlock(context, "pdp_note");
            return (
                <DetailsBlock section={section} zone={zone}>
                    <TextBlock context={context} section={section} title={title} body={body} />
                </DetailsBlock>
            );
        },
    },
    "bazaar.pdp_related": {
        Component: function Related({ section, settings, context }) {
            const tp = useTranslations("product");
            const products = context.shell.data.related.slice(0, relatedLimit(settings));
            if (products.length === 0) return emptyBlock(context, "pdp_related", "noData");
            return (
                <RailBlock>
                    <ProductRail
                        title={localText(section.settings.title, context.locale) ?? tp("related")}
                        icon={Sparkles}
                        products={products}
                        href={context.shell.category?.href}
                        now={context.now}
                        variant="boxed"
                    />
                </RailBlock>
            );
        },
    },
    "bazaar.pdp_more_from_brand": {
        Component: function MoreFromBrand({ section, settings, context }) {
            const t = useTranslations("bazaar.pdp");
            const { brand } = context.shell;
            const products = context.shell.data.moreFromBrand.slice(0, relatedLimit(settings));
            if (!brand || products.length === 0) return emptyBlock(context, "pdp_more_from_brand", "noData");
            return (
                <RailBlock>
                    <ProductRail
                        title={localText(section.settings.title, context.locale) ?? t("moreFromBrand", { brand: brand.name })}
                        icon={Layers}
                        products={products}
                        href={brand.href}
                        now={context.now}
                        variant="boxed"
                    />
                </RailBlock>
            );
        },
    },
    "bazaar.pdp_recently_viewed": {
        Component: function Recent({ section, context }) {
            const tRecent = useTranslations("recent");
            const { data } = context.shell;
            return (
                <RecentlyViewedRail
                    initial={data.recent}
                    excludeId={data.model.product.id}
                    title={localText(section.settings.title, context.locale) ?? tRecent("title")}
                    href="/account/recently-viewed"
                    now={context.now}
                />
            );
        },
    },
    "bazaar.pdp_collection": {
        load: (context, settings) => loadCollectionBlock(context, settings),
        Component: ({ section, context, data }) => {
            const loaded = data as CollectionBlockData;
            const rail = <CollectionRail context={context} section={section} data={loaded} />;
            return loaded.collection && loaded.products.length > 0 ? <RailBlock>{rail}</RailBlock> : rail;
        },
    },
};
