"use client";

import { cn } from "@calibra/shared";
import { ArrowDownUp, Check, SlidersHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useState, useTransition } from "react";

import { Button, Spinner } from "#/components/ui/button";
import { Checkbox, Input } from "#/components/ui/field";
import { Sheet } from "#/components/ui/sheet";
import { type CatalogParams, catalogHref, FILTER_KEYS, hasActiveFilters, SORTS } from "#/lib/catalog-query";
import { formatNumber, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";

export interface FacetBrand {
    value: string;
    label: string;
}

export interface FacetAttribute {
    code: string;
    name: string;
    terms: { slug: string; label: string }[];
}

interface CatalogNav {
    pending: boolean;
    navigate: (changes: Partial<Record<keyof CatalogParams, string | null>>) => void;
}

const NavContext = createContext<CatalogNav>({ pending: false, navigate: () => {} });

/**
 * Shared navigation for the catalog's controls: every filter / sort change pushes the new URL in a
 * transition (instant apply, back button works, URL is shareable) and exposes `pending`, so the
 * grid can dim while the next page of results streams in instead of the page going blank.
 */
export function CatalogNavProvider({
    pathname,
    params,
    children,
}: {
    pathname: string;
    params: CatalogParams;
    children: ReactNode;
}) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const navigate: CatalogNav["navigate"] = (changes) => {
        startTransition(() => router.push(catalogHref(pathname, params, changes), { scroll: false }));
    };
    return <NavContext.Provider value={{ pending, navigate }}>{children}</NavContext.Provider>;
}

/** The results region: dims and announces "updating" while a filter change is in flight. */
export function PendingRegion({ children }: { children: ReactNode }) {
    const { pending } = useContext(NavContext);
    const t = useTranslations("catalog");
    return (
        <div aria-busy={pending || undefined} className="relative">
            <div className={cn("transition-opacity duration-200", pending && "pointer-events-none opacity-50")}>{children}</div>
            {pending ? (
                <div className="pointer-events-none absolute inset-x-0 top-10 flex justify-center">
                    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-raised px-4 py-2 text-sm font-medium text-foreground shadow-lift">
                        <Spinner className="text-accent-ink" />
                        {t("updating")}
                    </span>
                </div>
            ) : null}
        </div>
    );
}

function sortLabel(t: ReturnType<typeof useTranslations<"catalog">>, sort: string | undefined): string {
    const labels: Record<string, string> = {
        featured: t("sortFeatured"),
        newest: t("sortNewest"),
        price_asc: t("sortPriceAsc"),
        price_desc: t("sortPriceDesc"),
        popularity: t("sortPopularity"),
    };
    return (sort && labels[sort]) || t("sortDefault");
}

/** Desktop sort control: a row of segmented options (one click, no dropdown to open). */
export function SortTabs({ current }: { current: string | undefined }) {
    const t = useTranslations("catalog");
    const { navigate } = useContext(NavContext);
    const options = [undefined, ...SORTS];
    return (
        <div className="hidden items-center gap-1 lg:flex">
            <ArrowDownUp aria-hidden="true" className="me-1 size-4 text-muted-foreground" />
            <span className="me-1 text-sm text-muted-foreground">{t("sort")}:</span>
            {options.map((sort) => {
                const active = (current ?? undefined) === sort;
                return (
                    <button
                        key={sort ?? "default"}
                        type="button"
                        aria-pressed={active}
                        onClick={() => navigate({ sort: sort ?? null })}
                        className={cn(
                            "rounded-full px-3 py-1.5 text-sm transition",
                            active
                                ? "bg-accent-soft font-semibold text-accent-ink"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                    >
                        {sortLabel(t, sort)}
                    </button>
                );
            })}
        </div>
    );
}

type Draft = Pick<CatalogParams, "brand" | "min" | "max" | "in_stock" | "on_sale" | "featured" | "attr">;

function draftFrom(params: CatalogParams): Draft {
    return {
        brand: params.brand,
        min: params.min,
        max: params.max,
        in_stock: params.in_stock,
        on_sale: params.on_sale,
        featured: params.featured,
        attr: params.attr,
    };
}

/**
 * The filter fields, controlled by a {@link Draft}. Desktop applies each change immediately
 * (`onChange` navigates); the mobile sheet edits a local draft and applies it on "Show results".
 */
function FilterFields({
    draft,
    onChange,
    brands,
    attributes,
    symbol,
    instant,
}: {
    draft: Draft;
    onChange: (next: Draft, commit?: boolean) => void;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    symbol: string;
    instant: boolean;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const [showAllBrands, setShowAllBrands] = useState(false);
    const [min, setMin] = useState(draft.min ?? "");
    const [max, setMax] = useState(draft.max ?? "");
    const visibleBrands = showAllBrands ? brands : brands.slice(0, 8);
    const priceDirty = (draft.min ?? "") !== min || (draft.max ?? "") !== max;
    const commitPrice = () => onChange({ ...draft, min: min.trim() || undefined, max: max.trim() || undefined }, true);
    const groupTitle = "mb-2.5 text-sm font-bold text-foreground";

    return (
        <div className="divide-y divide-border">
            <fieldset className="pb-5">
                <legend className={groupTitle}>{t("availability")}</legend>
                <Checkbox
                    label={t("inStockOnly")}
                    checked={Boolean(draft.in_stock)}
                    onChange={(event) => onChange({ ...draft, in_stock: event.target.checked ? "1" : undefined })}
                />
                <Checkbox
                    label={t("onSaleOnly")}
                    checked={Boolean(draft.on_sale)}
                    onChange={(event) => onChange({ ...draft, on_sale: event.target.checked ? "1" : undefined })}
                />
                <Checkbox
                    label={t("featuredOnly")}
                    checked={Boolean(draft.featured)}
                    onChange={(event) => onChange({ ...draft, featured: event.target.checked ? "1" : undefined })}
                />
            </fieldset>

            <fieldset className="py-5">
                <legend className={groupTitle}>{t("price", { symbol })}</legend>
                <form
                    className="space-y-2.5"
                    onSubmit={(event) => {
                        event.preventDefault();
                        commitPrice();
                    }}
                >
                    <div className="grid grid-cols-2 gap-2">
                        <Input
                            inputMode="numeric"
                            placeholder={t("priceMin")}
                            aria-label={t("priceMin")}
                            value={min}
                            onChange={(event) => setMin(event.target.value)}
                            onBlur={() => !instant && commitPrice()}
                            className="h-10"
                        />
                        <Input
                            inputMode="numeric"
                            placeholder={t("priceMax")}
                            aria-label={t("priceMax")}
                            value={max}
                            onChange={(event) => setMax(event.target.value)}
                            onBlur={() => !instant && commitPrice()}
                            className="h-10"
                        />
                    </div>
                    {instant && priceDirty ? (
                        <Button type="submit" variant="soft" size="sm" className="w-full">
                            {t("applyPrice")}
                        </Button>
                    ) : null}
                </form>
            </fieldset>

            {brands.length > 0 ? (
                <fieldset className="py-5">
                    <legend className={groupTitle}>{t("brand")}</legend>
                    <ul className="space-y-0.5">
                        {visibleBrands.map((brand) => {
                            const active = draft.brand === brand.value;
                            return (
                                <li key={brand.value}>
                                    <button
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => onChange({ ...draft, brand: active ? undefined : brand.value })}
                                        className={cn(
                                            "flex w-full items-center gap-3 rounded-md py-1.5 text-start text-sm transition",
                                            active ? "font-semibold text-foreground" : "text-foreground/85 hover:text-foreground",
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "grid size-5 shrink-0 place-items-center rounded-full border transition",
                                                active
                                                    ? "border-accent bg-accent text-accent-foreground"
                                                    : "border-border-strong bg-field",
                                            )}
                                        >
                                            {active ? <Check aria-hidden="true" strokeWidth={3} className="size-3" /> : null}
                                        </span>
                                        {brand.label}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    {brands.length > 8 ? (
                        <button
                            type="button"
                            onClick={() => setShowAllBrands((v) => !v)}
                            className="mt-2 text-sm font-semibold text-accent-ink hover:underline"
                        >
                            {showAllBrands ? t("showLess") : t("showAll", { count: formatNumber(brands.length, locale) })}
                        </button>
                    ) : null}
                </fieldset>
            ) : null}

            {attributes.map((attribute) => (
                <fieldset key={attribute.code} className="py-5">
                    <legend className={groupTitle}>{attribute.name}</legend>
                    <div className="flex flex-wrap gap-1.5">
                        {attribute.terms.map((term) => {
                            const value = `${attribute.code}:${term.slug}`;
                            const active = draft.attr === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => onChange({ ...draft, attr: active ? undefined : value })}
                                    className={cn(
                                        "rounded-full border px-3 py-1 text-sm transition",
                                        active
                                            ? "border-accent-ink bg-accent-soft font-semibold text-accent-ink"
                                            : "border-border-strong text-foreground hover:border-foreground/40",
                                    )}
                                >
                                    {term.label}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>
            ))}
        </div>
    );
}

function changesFrom(draft: Draft): Partial<Record<keyof CatalogParams, string | null>> {
    const changes: Partial<Record<keyof CatalogParams, string | null>> = {};
    for (const key of FILTER_KEYS) changes[key] = draft[key as keyof Draft] ?? null;
    return changes;
}

/** Desktop filter sidebar: every change applies instantly. */
export function FilterPanel({
    params,
    brands,
    attributes,
    symbol,
}: {
    params: CatalogParams;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    symbol: string;
}) {
    const t = useTranslations("catalog");
    const { navigate, pending } = useContext(NavContext);
    const active = hasActiveFilters(params);
    return (
        <div className="max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                    <SlidersHorizontal aria-hidden="true" className="size-4.5" />
                    {t("filters")}
                    {pending ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
                </h2>
                {active ? (
                    <button
                        type="button"
                        onClick={() => navigate(changesFrom({}))}
                        className="text-sm font-semibold text-accent-ink hover:underline"
                    >
                        {t("clearFilters")}
                    </button>
                ) : null}
            </div>
            <FilterFields
                key={`${params.min ?? ""}|${params.max ?? ""}`}
                draft={draftFrom(params)}
                onChange={(next) => navigate(changesFrom(next))}
                brands={brands}
                attributes={attributes}
                symbol={symbol}
                instant
            />
        </div>
    );
}

/**
 * Phone toolbar: "Filters" (with the active count) and "Sort" open bottom sheets. The filter sheet
 * edits a draft and applies it in one go — nothing reloads under the shopper's thumb.
 */
export function MobileCatalogBar({
    params,
    brands,
    attributes,
    symbol,
    total,
}: {
    params: CatalogParams;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    symbol: string;
    total: number;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const { navigate } = useContext(NavContext);
    const [sheet, setSheet] = useState<"filters" | "sort" | null>(null);
    const [draft, setDraft] = useState<Draft>(() => draftFrom(params));
    const activeCount = FILTER_KEYS.filter((key) => params[key]).length;

    const open = (which: "filters" | "sort") => {
        setDraft(draftFrom(params));
        setSheet(which);
    };

    return (
        <div className="sticky top-[7.25rem] z-20 -mx-4 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur-xl md:top-[4.5rem] lg:hidden">
            <Button variant="outline" size="sm" onClick={() => open("filters")} className="flex-1">
                <SlidersHorizontal aria-hidden="true" className="size-4" />
                {t("filters")}
                {activeCount > 0 ? (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-2xs font-bold text-accent-foreground">
                        {localDigits(activeCount, locale)}
                    </span>
                ) : null}
            </Button>
            <Button variant="outline" size="sm" onClick={() => open("sort")} className="flex-1">
                <ArrowDownUp aria-hidden="true" className="size-4" />
                <span className="truncate">{sortLabel(t, params.sort)}</span>
            </Button>

            <Sheet
                open={sheet === "filters"}
                onClose={() => setSheet(null)}
                title={t("filters")}
                footer={
                    <div className="flex gap-2">
                        <Button variant="ghost" onClick={() => setDraft({})}>
                            {t("clearFilters")}
                        </Button>
                        <Button
                            className="flex-1"
                            onClick={() => {
                                navigate(changesFrom(draft));
                                setSheet(null);
                            }}
                        >
                            {t("showResults")}
                        </Button>
                    </div>
                }
            >
                <FilterFields
                    key={`${draft.min ?? ""}|${draft.max ?? ""}|${sheet}`}
                    draft={draft}
                    onChange={(next) => setDraft(next)}
                    brands={brands}
                    attributes={attributes}
                    symbol={symbol}
                    instant={false}
                />
                <p className="pt-2 text-xs text-muted-foreground">{t("resultsNow", { count: total })}</p>
            </Sheet>

            <Sheet open={sheet === "sort"} onClose={() => setSheet(null)} title={t("sort")}>
                <ul className="space-y-1" aria-label={t("sort")}>
                    {[undefined, ...SORTS].map((sort) => {
                        const active = params.sort === sort;
                        return (
                            <li key={sort ?? "default"}>
                                <button
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                        navigate({ sort: sort ?? null });
                                        setSheet(null);
                                    }}
                                    className={cn(
                                        "flex w-full items-center justify-between rounded-lg px-3 py-3 text-start text-sm transition",
                                        active
                                            ? "bg-accent-soft font-semibold text-accent-ink"
                                            : "text-foreground hover:bg-muted",
                                    )}
                                >
                                    {sortLabel(t, sort)}
                                    {active ? <Check aria-hidden="true" className="size-4.5" /> : null}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </Sheet>
        </div>
    );
}
