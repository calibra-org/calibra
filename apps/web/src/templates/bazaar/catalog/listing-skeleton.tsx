import { ArrowDownWideNarrow, ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CatalogParams, CatalogSort } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import {
    activeFilterChips,
    activeFilterCount,
    amountLabel,
    type FacetAttribute,
    type FacetBrand,
    type FixedParams,
    SORT_OPTIONS,
    TOGGLE_KEYS,
} from "../lib/filter-model";
import { Chip } from "../ui/chip";
import { SkeletonText } from "../ui/feedback";
import { AdornedInput } from "../ui/field";
import { Breadcrumbs, Container, type Crumb } from "../ui/layout";
import { chipClasses } from "../ui/styles";

import { type CardRows, TYPICAL_CARD } from "./card-rows";
import { type CardStyle, effectiveSort, sortKey } from "./design-settings";
import {
    ATTRIBUTE_CHIPS,
    CHIP_BAR,
    CHIP_BAR_DIVIDER,
    CHIP_BAR_ROW,
    FILTER_BODY,
    FILTER_HEAD,
    FILTER_PANEL,
    FILTER_TITLE,
    LISTING_COLUMNS,
    LISTING_PAGE,
    LISTING_RESULTS,
    LISTING_SIDE,
    PAGE_COUNT,
    PAGE_HEAD,
    PAGE_TITLE,
    PRICE_ENDS,
    PRICE_FIELD_LABEL,
    PRICE_FIELDS,
    PRICE_FILTER,
    RESULTS_FOOT,
    SORT_BAR,
    SORT_COUNT,
    SORT_LABEL,
    SORT_TABS,
    sortTabClasses,
} from "./frame";
import { GRID_STYLE_CLASSES, ResultCardSkeleton } from "./grid";
import { NoResultsBox } from "./no-results";
import { priceChipText } from "./price-text";

/** Cards whose placeholders shimmer (what a screen shows at first); the rest only hold their space. */
const LIVE_CARDS = 8;

/** How many cards stand in for a first page nobody has counted yet. */
const UNKNOWN_CARDS = 12;

/** What is already known about a listing before its products are read. Everything is optional. */
export interface ListingSkeletonProps {
    /** Breadcrumbs after "home"; `null` for a page without them (search). */
    crumbs?: Crumb[] | null;
    title?: ReactNode;
    /** Matches; `null` = not known yet. */
    total?: number | null;
    /** The optional rows of the first page's cards. */
    cards?: readonly CardRows[];
    /** The price span in display major units; `null` = none, `undefined` = not known yet. */
    price?: { min: number; max: number } | null;
    currency?: string;
    brands?: readonly FacetBrand[];
    attributes?: readonly FacetAttribute[];
    params?: CatalogParams;
    fixed?: FixedParams;
    defaultSort?: CatalogSort | null;
    cardStyle?: CardStyle;
    banner?: ReactNode;
    above?: ReactNode;
    /** What an empty listing says and suggests, when `total` is 0. */
    empty?: { title?: string; body?: string; categories: CategoryNode[] };
    /**
     * The results may turn out to be none (a search), which is another page altogether: the title shows
     * at once, the results' placeholders only when the wait gets noticeable (`appear-late`).
     */
    late?: boolean;
    /** Where the filter panel starts (`FILTERS_BELOW_*`), as on the page. */
    className?: string;
}

type Filters = Required<Pick<ListingSkeletonProps, "params" | "fixed" | "brands" | "attributes" | "currency">> &
    Pick<ListingSkeletonProps, "price">;

/**
 * The listing while its products load, drawn on the page's own frames (`frame.ts`): whatever is known
 * without them (breadcrumbs, title, count, sort tabs, filters, chips) shows for real, and only the
 * product cards are placeholders. The controls are the real ones, `inert` until the page takes over.
 */
export function ListingSkeleton({
    crumbs,
    title,
    total = null,
    cards,
    price,
    currency = "",
    brands = [],
    attributes = [],
    params = {},
    fixed = {},
    defaultSort = null,
    cardStyle = "standard",
    banner,
    above,
    empty,
    late = false,
    className,
}: ListingSkeletonProps) {
    const t = useTranslations("bazaar.catalog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const filters: Filters = { params, fixed, brands, attributes, currency, price };
    const filtered = activeFilterCount(params, fixed) > 0;
    const controls = total !== 0 || filtered;
    const count = total === null ? null : t("results", { count: total, formatted: formatNumber(total, locale) });
    const shown: readonly CardRows[] = cards ?? Array.from({ length: UNKNOWN_CARDS }, () => TYPICAL_CARD);
    const sort = effectiveSort(params, defaultSort);
    return (
        <Container className={cn(LISTING_PAGE, className)}>
            <div aria-busy="true" className="contents">
                <output className="sr-only">{tc("loading")}</output>
                {crumbs === null ? null : crumbs ? (
                    <Breadcrumbs items={crumbs} />
                ) : (
                    <SkeletonText className="text-body-sm" widths={["w-44"]} />
                )}
                <header className={PAGE_HEAD}>
                    {title === undefined ? (
                        <SkeletonText className={PAGE_TITLE} widths={["w-48"]} />
                    ) : (
                        <h1 className={PAGE_TITLE}>{title}</h1>
                    )}
                    {total === 0 ? null : (
                        <div className={cn(PAGE_COUNT, "lg:hidden", late && "appear-late")}>
                            {count ?? <SkeletonText widths={["w-16"]} />}
                        </div>
                    )}
                </header>
                {banner}
                {above}
                {controls ? <ChipBarSkeleton filters={filters} sort={sort} className={late ? "appear-late" : undefined} /> : null}
                <div className={cn(controls && LISTING_COLUMNS, late && "appear-late")}>
                    {controls ? (
                        <div className={LISTING_SIDE} inert>
                            <FilterPanelSkeleton filters={filters} />
                        </div>
                    ) : null}
                    <div className={LISTING_RESULTS}>
                        {controls ? (
                            <div className={cn(SORT_BAR, "hidden lg:flex")} inert>
                                <span className={SORT_LABEL}>
                                    <ArrowDownWideNarrow aria-hidden="true" className="size-4.5" />
                                    {t("sortBy")}:
                                </span>
                                <ul className={SORT_TABS}>
                                    {SORT_OPTIONS.map((option) => (
                                        <li key={option ?? "default"}>
                                            <button type="button" className={sortTabClasses(option === sort)}>
                                                {t(`sorts.${sortKey(option)}`)}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                <div className={SORT_COUNT}>{count ?? <SkeletonText widths={["w-14"]} />}</div>
                            </div>
                        ) : null}
                        {filtered ? <ActiveFiltersSkeleton filters={filters} /> : null}
                        {total === 0 ? (
                            <NoResultsBox categories={empty?.categories ?? []} title={empty?.title} body={empty?.body} />
                        ) : (
                            <div aria-hidden="true">
                                <div className="overflow-hidden">
                                    <div className={GRID_STYLE_CLASSES[cardStyle]}>
                                        {shown.map((rows, index) => (
                                            <div
                                                key={index}
                                                className={cn("bg-surface", index >= LIVE_CARDS && "[&_*]:animate-none")}
                                            >
                                                <ResultCardSkeleton style={cardStyle} {...rows} />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div className={RESULTS_FOOT} />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </Container>
    );
}

/** The phone chip bar: the same chips the page opens with. */
function ChipBarSkeleton({ filters, sort, className }: { filters: Filters; sort: CatalogSort | null; className?: string }) {
    const t = useTranslations("bazaar.catalog");
    const { params, fixed, brands, attributes } = filters;
    return (
        <div className={cn(CHIP_BAR, className)} inert>
            <div className={CHIP_BAR_ROW}>
                <Chip iconStart={<ArrowDownWideNarrow aria-hidden="true" className="size-4" />} active={sort !== null}>
                    {t(`sorts.${sortKey(sort)}`)}
                </Chip>
                <Chip iconStart={<SlidersHorizontal aria-hidden="true" className="size-4" />}>{t("filter")}</Chip>
                <span aria-hidden="true" className={CHIP_BAR_DIVIDER} />
                {TOGGLE_KEYS.filter((key) => key !== "featured" && !(key in fixed)).map((key) => (
                    <Chip key={key} active={Boolean(params[key])}>
                        {t(`chips.${key}`)}
                    </Chip>
                ))}
                <Chip trailing="chevron">{t("price")}</Chip>
                {!("brand" in fixed) && brands.length > 0 ? <Chip trailing="chevron">{t("brand")}</Chip> : null}
                {attributes.slice(0, ATTRIBUTE_CHIPS).map((attribute) => (
                    <Chip key={attribute.code} trailing="chevron">
                        {attribute.name}
                    </Chip>
                ))}
            </div>
        </div>
    );
}

/** The applied filters of the URL, named as the page names them. */
function ActiveFiltersSkeleton({ filters }: { filters: Filters }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { params, fixed, brands, attributes, currency } = filters;
    const chips = activeFilterChips(params, { brands: [...brands], attributes: [...attributes] }, fixed);
    return (
        <div className="flex flex-wrap items-center gap-2" inert>
            {chips.map((chip) => {
                let text: string;
                if (chip.key === "brand") text = chip.label;
                else if (chip.key === "attr") text = `${chip.name}: ${chip.label}`;
                else if (chip.key === "price") text = priceChipText(chip, (value) => amountLabel(value, locale, currency), t);
                else text = t(`chips.${chip.key}`);
                return (
                    <span key={chip.key} className={chipClasses({ active: true })}>
                        <bdi>{text}</bdi>
                        <X aria-hidden="true" className="size-3.5" />
                    </span>
                );
            })}
            {chips.length > 1 ? <span className="px-2 py-1 text-body-sm font-bold text-accent-ink">{t("clearAll")}</span> : null}
        </div>
    );
}

/** One closed (or the open price) row of the filter accordion. */
function FilterRow({ title, expanded = false }: { title: string; expanded?: boolean }) {
    return (
        <div>
            <h3 className="flex min-h-13 items-center gap-2 py-3 text-body font-bold text-foreground">
                <span className="min-w-0 flex-1">{title}</span>
                <ChevronDown
                    aria-hidden="true"
                    className={cn("size-4 shrink-0 text-muted-foreground", expanded && "rotate-180")}
                />
            </h3>
        </div>
    );
}

/** The desktop filter panel as it opens: the switches, the price filter, a closed row per facet. */
function FilterPanelSkeleton({ filters }: { filters: Filters }) {
    const t = useTranslations("bazaar.catalog");
    const { fixed, params, brands, attributes } = filters;
    return (
        <div className={FILTER_PANEL}>
            <div className={FILTER_HEAD}>
                <h2 className={FILTER_TITLE}>{t("filters")}</h2>
            </div>
            <div className={FILTER_BODY}>
                <div className="divide-y divide-divider border-b border-divider">
                    {TOGGLE_KEYS.filter((key) => !(key in fixed)).map((key) => (
                        <div key={key} className="flex min-h-12 items-center gap-3 py-2">
                            <span className="min-w-0 flex-1 text-body font-medium text-foreground">{t(`toggles.${key}`)}</span>
                            <SwitchFrame on={Boolean(params[key])} />
                        </div>
                    ))}
                </div>
                <div className="divide-y divide-divider">
                    <div>
                        <FilterRow title={t("price")} expanded />
                        <div className="pt-0.5 pb-4">
                            <PriceSkeletonFields filters={filters} />
                        </div>
                    </div>
                    {!("brand" in fixed) && brands.length > 0 ? <FilterRow title={t("brand")} /> : null}
                    {attributes.map((attribute) => (
                        <FilterRow key={attribute.code} title={attribute.name} />
                    ))}
                </div>
            </div>
        </div>
    );
}

/** A `Switch` at rest (the real one needs its client callback). */
function SwitchFrame({ on }: { on: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "inline-flex h-6 w-11 shrink-0 items-center rounded-pill p-[3px] ring-[1.5px] ring-inset",
                on ? "justify-end bg-accent ring-accent" : "bg-surface ring-control-border/55",
            )}
        >
            <span
                className={cn("block size-4.5 rounded-full", on ? "bg-accent-foreground" : "scale-[0.78] bg-control-border/75")}
            />
        </span>
    );
}

/** The price filter: both fields, and the slider over the span when there is one. */
function PriceSkeletonFields({ filters }: { filters: Filters }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { price, currency } = filters;
    const ends = price ? [price.min, price.max] : [null, null];
    return (
        <div className={PRICE_FILTER}>
            <div className={PRICE_FIELDS}>
                {[t("priceFrom"), t("priceTo")].map((label, index) => (
                    <AdornedInput
                        key={label}
                        start={<span className={PRICE_FIELD_LABEL}>{label}</span>}
                        end={currency}
                        readOnly
                        placeholder={ends[index] === null ? undefined : formatNumber(ends[index]!, locale)}
                        inputClassName="tabular-nums"
                    />
                ))}
            </div>
            {price === null ? null : (
                <div className="flex flex-col">
                    <div className="px-1">
                        <div className="flex h-11 items-center">
                            <div className="flex h-1 w-full items-center justify-between rounded-pill bg-accent">
                                <span className="size-5 rounded-full border-2 border-accent bg-surface shadow-xs" />
                                <span className="size-5 rounded-full border-2 border-accent bg-surface shadow-xs" />
                            </div>
                        </div>
                    </div>
                    <div className={PRICE_ENDS}>
                        {ends.map((end, index) =>
                            end === null ? (
                                <SkeletonText key={index} widths={["w-20"]} />
                            ) : (
                                <span key={index}>{amountLabel(end, locale, currency)}</span>
                            ),
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
