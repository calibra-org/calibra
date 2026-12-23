import { useLocale, useTranslations } from "next-intl";

import { Zone } from "#/composer/runtime/render-zone";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { CatalogParams } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import type { CategoryLandingModel, ListingModel } from "#/lib/page-models/catalog";

import { categoryListingHref } from "../catalog/category-href";
import { listingDesign } from "../catalog/design-settings";
import { FILTERS_BELOW_CHIPS, LANDING_HEAD, LANDING_PAGE, PAGE_COUNT, PAGE_HEAD, PAGE_TITLE } from "../catalog/frame";
import { SubcategoryChips } from "../catalog/landing-parts";
import { ListingView } from "../catalog/listing-view";
import { CategoryShortcuts } from "../catalog/personal-shortcuts";
import { BAZAAR_KIT } from "../composer/kit";
import type { ListingContext } from "../composer/listing/context";
import { LISTING_RENDERERS } from "../composer/listing/sections";
import type { CategoryNode } from "../lib/category-tree";
import { ButtonLink } from "../ui/button";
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

/**
 * One dynamic zone of the listing page (renderers and kit filled in). Every block is awaited: the
 * landing's data is one read the page already waited for, and a block that streamed in later would
 * push the ones under it (or, above the grid, the grid itself).
 */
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
            eager={sections.length}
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
    return (
        <Container className={LANDING_PAGE}>
            <Breadcrumbs items={data.crumbs} />
            <LandingHead name={data.node.name} total={landing.total} pathname={data.pathname} />
            <ListingZone zone="landing" design={design} context={context} />
            {design.edit ? <AboveGridPreview design={design} context={context} /> : null}
        </Container>
    );
}

/** The landing's title row: the name, its product count and (desktop) the way to all of them. */
export function LandingHead({ name, total, pathname }: { name: string; total: number; pathname: string }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const formatted = formatNumber(total, locale);
    return (
        <header className={LANDING_HEAD}>
            <div className={PAGE_HEAD}>
                <h1 className={PAGE_TITLE}>{name}</h1>
                {total > 0 ? <p className={PAGE_COUNT}>{t("results", { count: total, formatted })}</p> : null}
            </div>
            {total > 0 ? (
                <ButtonLink
                    href={categoryListingHref(pathname)}
                    variant="outline"
                    size="sm"
                    iconEnd={<ChevronForward className="size-3.5" />}
                    className="hidden lg:inline-flex"
                >
                    {t("seeAllProducts", { formatted, name })}
                </ButtonLink>
            ) : null}
        </header>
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
            className={children.length > 0 ? FILTERS_BELOW_CHIPS : undefined}
            shortcuts={
                design.edit || context.shell.recsActive !== true
                    ? undefined
                    : {
                          mobile: <CategoryShortcuts categoryId={data.id} at="mobile" label={t("shortcuts")} />,
                          desktop: <CategoryShortcuts categoryId={data.id} at="desktop" label={t("shortcuts")} />,
                      }
            }
            above={
                <>
                    <SubcategoryChips nodes={children} />
                    {hasZone ? <ListingZone zone="above_grid" design={design} context={context} /> : null}
                </>
            }
        />
    );
}
