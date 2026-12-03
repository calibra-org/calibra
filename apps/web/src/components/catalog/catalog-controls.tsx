"use client";

import { cn } from "@raayti/shared";
import { ArrowDownUp, Check, SlidersHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useEffect, useState, useTransition } from "react";

import { type FacetAttribute, type FacetBrand, FilterFields } from "#/components/catalog/filter-fields";
import { Button, Spinner } from "#/components/ui/button";
import { Sheet } from "#/components/ui/sheet";
import { activeFilterCount, draftChanges, draftFromParams, type FilterDraft, probeQuery, sameDraft } from "#/lib/catalog-filters";
import { type CatalogParams, catalogHref, SORTS } from "#/lib/catalog-query";
import { localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";

export type { FacetAttribute, FacetBrand };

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

/** Desktop filter sidebar: every change applies instantly. Sticky; scrolls on its own only when taller than the viewport. */
export function FilterPanel({
    params,
    brands,
    attributes,
    price,
    symbol,
}: {
    params: CatalogParams;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    price: { min: number; max: number } | null;
    symbol: string;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const { navigate, pending } = useContext(NavContext);
    const count = activeFilterCount(params);
    return (
        <section
            aria-labelledby="catalog-filters-title"
            className="overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface [scrollbar-color:var(--color-border-strong)_transparent] [scrollbar-width:thin] lg:max-h-[calc(100dvh-7rem)]"
        >
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                <h2 id="catalog-filters-title" className="flex items-center gap-2 text-base font-bold text-foreground">
                    <SlidersHorizontal aria-hidden="true" className="size-4.5 text-muted-foreground" />
                    {t("filters")}
                    {count > 0 ? (
                        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-2xs font-bold text-accent-foreground">
                            <span className="sr-only">{t("activeCount", { count })}</span>
                            <span aria-hidden="true">{localDigits(count, locale)}</span>
                        </span>
                    ) : null}
                    {pending ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
                </h2>
                {count > 0 ? (
                    <button
                        type="button"
                        onClick={() => navigate(draftChanges({}))}
                        className="rounded-md px-1 text-sm font-semibold text-accent-ink outline-none hover:underline focus-visible:ring-4 focus-visible:ring-ring"
                    >
                        {t("clearAll")}
                    </button>
                ) : null}
            </div>
            <FilterFields
                draft={draftFromParams(params)}
                onChange={(next) => navigate(draftChanges(next))}
                brands={brands}
                attributes={attributes}
                price={price}
                symbol={symbol}
                live
            />
        </section>
    );
}

/**
 * How many products `draft` would show, for the sheet's apply button: the server's `total` while
 * the draft matches the URL, else a debounced `limit=1` read of `/api/products` (the same BFF the
 * listing pages read through). `total` is `null` while counting or after a failed read.
 */
function useDraftTotal(
    params: CatalogParams,
    draft: FilterDraft,
    fixed: Partial<Pick<CatalogParams, "category" | "collection">>,
    total: number,
    enabled: boolean,
): { total: number | null; counting: boolean } {
    const locale = useLocale();
    const dirty = !sameDraft(draft, draftFromParams(params));
    const query = enabled && dirty ? probeQuery(params, draft, fixed, locale) : null;
    const [result, setResult] = useState<{ query: string; total: number | null } | null>(null);

    useEffect(() => {
        if (query === null) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            fetch(`/api/products?${query}`, { signal: controller.signal })
                .then((response) => (response.ok ? (response.json() as Promise<{ meta?: { total?: number } }>) : null))
                .then((body) => setResult({ query, total: typeof body?.meta?.total === "number" ? body.meta.total : null }))
                .catch(() => {
                    if (!controller.signal.aborted) setResult({ query, total: null });
                });
        }, 250);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query]);

    if (!dirty || query === null) return { total, counting: false };
    if (result && result.query === query) return { total: result.total, counting: false };
    return { total: null, counting: true };
}

/**
 * Phone toolbar: "Filters" (with the active count) and "Sort" open bottom sheets. The filter sheet
 * edits a draft and applies it in one go — nothing reloads under the shopper's thumb — and its
 * apply button says how many products the draft would show.
 */
export function MobileCatalogBar({
    params,
    fixed,
    brands,
    attributes,
    price,
    symbol,
    total,
}: {
    params: CatalogParams;
    /** The page's own scope (a category page's category, a collection), for the draft's count. */
    fixed: Partial<Pick<CatalogParams, "category" | "collection">>;
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    price: { min: number; max: number } | null;
    symbol: string;
    total: number;
}) {
    const t = useTranslations("catalog");
    const locale = useLocale();
    const { navigate } = useContext(NavContext);
    const [sheet, setSheet] = useState<"filters" | "sort" | null>(null);
    const [draft, setDraft] = useState<FilterDraft>(() => draftFromParams(params));
    const activeCount = activeFilterCount(params);
    const draftCount = activeFilterCount(draft);
    const probe = useDraftTotal(params, draft, fixed, total, sheet === "filters");

    const open = (which: "filters" | "sort") => {
        setDraft(draftFromParams(params));
        setSheet(which);
    };

    return (
        <div className="sticky top-[7.25rem] z-20 -mx-4 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur-xl md:top-[4.5rem] lg:hidden">
            <Button variant="outline" size="sm" onClick={() => open("filters")} className="flex-1">
                <SlidersHorizontal aria-hidden="true" className="size-4" />
                {t("filters")}
                {activeCount > 0 ? (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-2xs font-bold text-accent-foreground">
                        <span className="sr-only">{t("activeCount", { count: activeCount })}</span>
                        <span aria-hidden="true">{localDigits(activeCount, locale)}</span>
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
                flush
                footer={
                    <div className="flex items-center gap-2">
                        <Button variant="ghost" onClick={() => setDraft({})} disabled={draftCount === 0}>
                            {t("clearAll")}
                        </Button>
                        <Button
                            className="flex-1"
                            disabled={probe.total === 0}
                            onClick={() => {
                                navigate(draftChanges(draft));
                                setSheet(null);
                            }}
                        >
                            {probe.counting ? <Spinner /> : null}
                            <span aria-live="polite">
                                {probe.total === null ? t("showResults") : t("showProducts", { count: probe.total })}
                            </span>
                        </Button>
                    </div>
                }
            >
                <FilterFields
                    draft={draft}
                    onChange={setDraft}
                    brands={brands}
                    attributes={attributes}
                    price={price}
                    symbol={symbol}
                    live={false}
                />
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
