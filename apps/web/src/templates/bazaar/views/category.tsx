import { useLocale, useTranslations } from "next-intl";

import { Zone } from "#/composer/runtime/render-zone";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { CatalogParams } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import type { CategoryLandingModel, ListingModel } from "#/lib/page-models/catalog";

import { categoryListingHref } from "../catalog/category-href";
import { listingDesign } from "../catalog/design-settings";
import { ListingView } from "../catalog/listing-view";
import { CategoryShortcuts } from "../catalog/personal-shortcuts";
import { BAZAAR_KIT } from "../composer/kit";
import type { ListingContext } from "../composer/listing/context";
import { LISTING_RENDERERS } from "../composer/listing/sections";
import { leadingWithoutLoad } from "../composer/product/blocks";
import type { CategoryNode } from "../lib/category-tree";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { Breadcrumbs, ChevronForward, type Crumb, Container } from "../ui/layout";

export { categoryListingHref };

/** The category being shown, in menu-tree form (name, href, image, children). */
export interface CategoryViewData {
    node: CategoryNode;
    /** Ancestors then the category itself, as breadcrumbs. */
    crumbs: Crumb[];
    /** The category page path (`/category/<slug>`). */
    pathname: string;
    /** The API category id the listing filters on. */
    id: number;
    /** Sub-categories at any depth (breadth first) for the landing's tiles. */
    tiles: CategoryNode[];
    /** The shop's root categories (empty-state suggestions). */
    roots: CategoryNode[];
    /** The category's description as plain text (the category hero block's default copy), or `null`. */
    description: string | null;
}

/** One dynamic zone of the listing page (renderers, kit, and the streaming split filled in). */
function ListingZone({ zone, design, context }: { zone: string; design: ResolvedDesign; context: ListingContext }) {
    const sections = design.document.pages.listing?.zones[zone] ?? [];
    return (
        <Zone
            page="listing"
            zone={zone}
            design={design}
            context={context}
            renderers={LISTING_RENDERERS}
            kit={BAZAAR_KIT}
            eager={leadingWithoutLoad(sections, LISTING_RENDERERS)}
        />
    );
}

/**
 * A category with sub-categories and no filters in the URL: a landing page. Breadcrumbs and the
 * title with its product count stay fixed; below them the `landing` zone of the shop's design
 * renders (by default the classic blocks: sub-category tiles, the category's deals band, price
 * shortcut tiles, a ranked best-seller list between two bands, newest and featured rails, and "see
 * all products"). Every rail's "see all" opens the category listing with the matching sort or
 * filter preset. Blocks without data are hidden, never padded.
 *
 * In the editor's frame the `above_grid` zone renders at the end too (framed and labelled), so the
 * merchant can arrange what the listing shows above its grid from the same canvas.
 */
export function CategoryLandingView({
    data,
    landing,
    design,
    context,
}: {
    data: CategoryViewData;
    landing: CategoryLandingModel;
    design: ResolvedDesign;
    context: ListingContext;
}) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const name = data.node.name;
    const total = formatNumber(landing.total, locale);

    return (
        <Container className="flex flex-col gap-5 py-3 lg:gap-8 lg:py-5">
            <Breadcrumbs items={data.crumbs} />
            <header className="flex items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="text-title font-black text-foreground lg:text-headline">{name}</h1>
                    {landing.total > 0 ? (
                        <p className="text-body-sm text-muted-foreground tabular-nums">
                            {t("results", { count: landing.total, formatted: total })}
                        </p>
                    ) : null}
                </div>
                {landing.total > 0 ? (
                    <ButtonLink
                        href={categoryListingHref(data.pathname)}
                        variant="outline"
                        size="sm"
                        iconEnd={<ChevronForward className="size-3.5" />}
                        className="hidden lg:inline-flex"
                    >
                        {t("seeAllProducts", { formatted: total, name })}
                    </ButtonLink>
                ) : null}
            </header>
            <ListingZone zone="landing" design={design} context={context} />
            {design.edit ? <AboveGridPreview design={design} context={context} /> : null}
        </Container>
    );
}

/** Editor frame only: the listing's `above_grid` zone, shown under the landing it never appears on. */
function AboveGridPreview({ design, context }: { design: ResolvedDesign; context: ListingContext }) {
    const t = useTranslations("composer.sections.cat_common");
    return (
        <section
            aria-label={t("above_grid_preview")}
            className="flex flex-col gap-3 rounded-card border border-dashed border-border-strong p-3"
        >
            <p className="text-body-sm text-muted-foreground">{t("above_grid_preview")}</p>
            <ListingZone zone="above_grid" design={design} context={context} />
        </section>
    );
}

/**
 * A leaf category, or any category with filters/sort in the URL: the listing scoped to it, with its
 * sub-categories (if any) as chips and the design's `above_grid` blocks above the results, its
 * default sort (when the URL has none) and its card style.
 */
export function CategoryListingView({
    data,
    params,
    model,
    design,
    context,
}: {
    data: CategoryViewData;
    params: CatalogParams;
    model: ListingModel;
    design: ResolvedDesign;
    context: ListingContext;
}) {
    const t = useTranslations("bazaar.catalog");
    const children = data.node.children;
    const hasZone = design.edit !== null || (design.document.pages.listing?.zones.above_grid ?? []).length > 0;
    const { defaultSort, cardStyle } = listingDesign(design);
    const chips =
        children.length > 0 ? (
            <nav
                aria-label={t("subcategories")}
                data-drag-scroll=""
                className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:flex-wrap lg:px-0"
            >
                {children.map((child) => (
                    <ChipLink key={child.id} href={child.href}>
                        {child.name}
                    </ChipLink>
                ))}
            </nav>
        ) : null;
    return (
        <ListingView
            kind="category"
            pathname={data.pathname}
            params={params}
            fixed={{ category: String(data.id) }}
            model={model}
            title={data.node.name}
            crumbs={data.crumbs}
            noResultsCategories={children.length > 0 ? children : data.roots}
            defaultSort={defaultSort}
            cardStyle={cardStyle}
            shortcuts={
                design.edit || context.shell.recsActive !== true
                    ? undefined
                    : {
                          mobile: <CategoryShortcuts categoryId={data.id} at="mobile" label={t("shortcuts")} />,
                          desktop: <CategoryShortcuts categoryId={data.id} at="desktop" label={t("shortcuts")} />,
                      }
            }
            above={
                chips || hasZone ? (
                    <>
                        {chips}
                        {hasZone ? <ListingZone zone="above_grid" design={design} context={context} /> : null}
                    </>
                ) : null
            }
        />
    );
}
