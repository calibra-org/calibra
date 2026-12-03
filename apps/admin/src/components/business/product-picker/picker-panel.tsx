"use client";

import { Combobox } from "@base-ui/react/combobox";
import { directionFor, isLocale } from "@raayti/shared/i18n";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type EmptyFilterChip, EmptyState } from "#/components/empty-state";
import { Button, IconButton } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { ArrowStart, Check, ChevronEnd, RefreshCw, Search, SearchX, TriangleAlert, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import {
    activeFilterCount,
    DEFAULT_PICKER_FILTERS,
    filterVariations,
    hasVersions,
    type PickerFilters,
    type PickerProduct,
    type PickerVariation,
    type ProductPick,
    pushPickerRecent,
    readPickerRecents,
} from "#/lib/products/product-picker";
import { useCategoriesTree } from "#/lib/products/queries";
import { useProductPickerRows, useProductPickerSearch, useProductPickerVariations } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import { LABEL_HEIGHT_CLASS, PanelFrame, PanelFooter, SKELETON_ROWS } from "./panel-frame";
import { ProductRowBody, ROW_HEIGHT_CLASS, SkeletonRowBody, VariationRowBody } from "./product-row";

export interface PickerPanelProps {
    /** `select`: toggle products in a selection; `add`: each pick is handed to the host (order lines). */
    mode: "select" | "add";
    multiple: boolean;
    /** Selected product ids (select mode), marked in the list. */
    selected: readonly number[];
    /** How many times each product was added (add mode), shown on its row. */
    added: ReadonlyMap<number, number>;
    /** Add mode: variable products open their versions; a version is what gets added. */
    variations: boolean;
    /** Why a product (or version) cannot be picked, or `null`. */
    unavailable?: (product: PickerProduct, variation: PickerVariation | null) => string | null;
    defaultFilters?: Partial<PickerFilters>;
    onToggle: (product: PickerProduct) => void;
    onAdd: (pick: ProductPick) => void;
    /** Close the picker (Done, ⌘↵, a single pick, Escape). */
    onDone: () => void;
    /** Bottom sheet on phones: the list takes the height, the footer is the Done button. */
    sheet?: boolean;
}

/** Item values: products and versions share one listbox, so they are namespaced. */
const productValue = (id: number) => `p:${id}`;
const variationValue = (id: number) => `v:${id}`;

function storage(): Storage | null {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

/**
 * The product picker's panel: a search box driving a listbox (Base UI `Combobox`, inline, inside the
 * host's popover or sheet), filter chips, recents and best-sellers for an empty query, ranked
 * results with highlighted matches, infinite scroll, a versions step for order lines, and
 * keyboard operation (↑↓, Enter, ⌘/Ctrl+Enter done, Esc). Its frame has fixed dimensions from the
 * first paint, the lazy placeholder draws the same frame, and every row is one height, so opening,
 * typing and loading never move anything.
 */
export function PickerPanel({
    mode,
    multiple,
    selected,
    added,
    variations,
    unavailable,
    defaultFilters,
    onToggle,
    onAdd,
    onDone,
    sheet = false,
}: PickerPanelProps) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    const dir = isLocale(locale) ? directionFor(locale) : "rtl";
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState("");
    /** What is typed in the versions step (it narrows the versions; the product search is kept for «back»). */
    const [versionQuery, setVersionQuery] = useState("");
    const [filters, setFilters] = useState<PickerFilters>({ ...DEFAULT_PICKER_FILTERS, ...defaultFilters });
    const [step, setStep] = useState<PickerProduct | null>(null);
    const [recents, setRecents] = useState<number[]>(() => readPickerRecents(storage()));
    const highlighted = useRef<string | undefined>(undefined);

    const search = useProductPickerSearch(query, filters, step === null);
    const showRecents = step === null && search.settledQuery === "" && activeFilterCount(filters) === 0 && recents.length > 0;
    const recentRows = useProductPickerRows(showRecents ? recents : NO_IDS);
    const versions = useProductPickerVariations(step?.id ?? null);
    const shownVersions = useMemo(() => filterVariations(versions.data ?? [], versionQuery), [versions.data, versionQuery]);
    const openVersions = (product: PickerProduct) => {
        setVersionQuery("");
        setStep(product);
    };

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    /**
     * A new list starts at its top: on open (Base UI would scroll a ticked row into view, which reads
     * as the list jumping) and whenever the query, the filters or the step change.
     */
    const listKey = `${search.settledQuery}|${JSON.stringify(filters)}|${step?.id ?? ""}|${search.items.length > 0}`;
    useEffect(() => {
        const list = listRef.current;
        if (list === null) return;
        list.scrollTop = 0;
        const frame = requestAnimationFrame(() => {
            list.scrollTop = 0;
        });
        return () => cancelAnimationFrame(frame);
    }, [listKey]);

    /** The products listed under the recents (suggestions skip what recents already show). */
    const results = useMemo(() => {
        if (!showRecents) return search.items;
        const shown = new Set(recents);
        return search.items.filter((row) => !shown.has(row.id));
    }, [search.items, showRecents, recents]);

    const productReason = useCallback(
        (product: PickerProduct): string | null => {
            const own = unavailable?.(product, null) ?? null;
            if (own !== null) return own;
            if (product.deleted) return t("reasons.trashed");
            return null;
        },
        [unavailable, t],
    );

    const remember = (id: number) => setRecents(pushPickerRecent(storage(), id));

    const pickProduct = (product: PickerProduct) => {
        if (productReason(product) !== null) return;
        if (mode === "add" && variations && hasVersions(product)) {
            openVersions(product);
            return;
        }
        remember(product.id);
        if (mode === "add") {
            onAdd({ product, variation: null });
            return;
        }
        onToggle(product);
        if (!multiple) onDone();
    };

    const pickVariation = (variation: PickerVariation) => {
        if (step === null || unavailable?.(step, variation)) return;
        remember(step.id);
        onAdd({ product: step, variation });
        setStep(null);
        inputRef.current?.focus();
    };

    const byValue = useMemo(() => {
        const map = new Map<string, { product?: PickerProduct; variation?: PickerVariation }>();
        for (const row of recentRows) if (row.status === "ready") map.set(productValue(row.id), { product: row.row });
        for (const row of results) map.set(productValue(row.id), { product: row });
        for (const row of versions.data ?? []) map.set(variationValue(row.id), { variation: row });
        return map;
    }, [recentRows, results, versions.data]);

    /**
     * The options in the order they render, handed to Base UI as `items` (with no local filter, the
     * server already searched) so keyboard navigation and "the first row is always highlighted"
     * (Enter picks what is on top) follow the list exactly.
     */
    const optionValues = useMemo(() => {
        if (step !== null) return shownVersions.map((row) => variationValue(row.id));
        const recent = showRecents ? recentRows.filter((row) => row.status === "ready").map((row) => productValue(row.id)) : [];
        return [...recent, ...results.map((row) => productValue(row.id))];
    }, [step, shownVersions, showRecents, recentRows, results]);
    const indexOf = useMemo(() => new Map(optionValues.map((value, index) => [value, index])), [optionValues]);

    const choose = (value: string | null | undefined) => {
        if (!value) return;
        const hit = byValue.get(value);
        if (hit?.variation) pickVariation(hit.variation);
        else if (hit?.product) pickProduct(hit.product);
    };

    const back = () => {
        setStep(null);
        inputRef.current?.focus();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        const baseUi = event as KeyboardEvent<HTMLInputElement> & { preventBaseUIHandler?: () => void };
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            baseUi.preventBaseUIHandler?.();
            onDone();
            return;
        }
        const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
        const backward = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
        const caretAtEnd = event.currentTarget.selectionStart === event.currentTarget.value.length;
        if (step === null && event.key === forward && caretAtEnd && highlighted.current?.startsWith("p:")) {
            const product = byValue.get(highlighted.current)?.product;
            if (product && mode === "add" && variations && hasVersions(product) && productReason(product) === null) {
                event.preventDefault();
                baseUi.preventBaseUIHandler?.();
                openVersions(product);
            }
            return;
        }
        const empty = event.currentTarget.value === "";
        if (step !== null && (event.key === "Escape" || (empty && (event.key === backward || event.key === "Backspace")))) {
            event.preventDefault();
            event.stopPropagation();
            baseUi.preventBaseUIHandler?.();
            back();
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            baseUi.preventBaseUIHandler?.();
            onDone();
        }
    };

    /** Infinite scroll: the next page loads when the last rows come into view (or the highlight nears them). */
    const sentinelRef = useRef<HTMLDivElement>(null);
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = search;
    useEffect(() => {
        const node = sentinelRef.current;
        if (node === null || step !== null || !hasNextPage) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
            },
            { root: listRef.current, rootMargin: "128px" },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage, step, results.length]);

    const onHighlight = (value: string | undefined) => {
        highlighted.current = value;
        if (value === undefined || step !== null || !hasNextPage || isFetchingNextPage) return;
        const index = results.findIndex((row) => productValue(row.id) === value);
        if (index >= results.length - 3) void fetchNextPage();
    };

    const firstLoad = step === null && search.isPending && search.items.length === 0;
    const failed = step === null ? search.isError && search.items.length === 0 : versions.isError;
    const total = step === null ? search.total : (versions.data?.length ?? 0);
    const statusText = statusMessage();

    function statusMessage(): string {
        if (step !== null) return versions.data ? t("live.versions", { count: versions.data.length }) : "";
        if (search.isSearching || firstLoad) return "";
        if (search.settledQuery === "") return t("live.suggestions", { count: results.length });
        return t("live.results", { count: total, formatted: formatNumber(total, locale) });
    }

    /** The results group's label: what the list is (or, after a one-typo retry, that it is approximate). */
    function resultsLabel(): ReactNode {
        if (search.settledQuery === "") return activeFilterCount(filters) > 0 ? t("groups.filtered") : t("groups.popular");
        if (!search.fuzzy) return t("groups.results");
        return (
            <span className="flex min-w-0 items-center gap-1.5">
                <SearchX className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.rich("fuzzy", { query: search.settledQuery, q: bdi })}</span>
            </span>
        );
    }

    const selectedSet = useMemo(() => new Set(selected), [selected]);
    return (
        <PanelFrame>
            {/**
             * The selection is the host's, not Base UI's: Base UI's value stays empty, so every press
             * (or Enter) reports the row and the picker toggles or adds it. Handing Base UI the ticked
             * rows would make it highlight and scroll to one on open, which reads as the list jumping;
             * the ticks reach assistive tech through `aria-selected` on the options instead.
             */}
            <Combobox.Root<string>
                inline
                open
                value={null}
                onValueChange={(next) => choose(next)}
                inputValue={step === null ? query : versionQuery}
                onInputValueChange={(next, details) => {
                    if (details.reason === "input-change" || details.reason === "input-clear" || details.reason === "clear-press")
                        (step === null ? setQuery : setVersionQuery)(next);
                }}
                onItemHighlighted={(value) => onHighlight(value as string | undefined)}
                items={optionValues}
                filter={null}
                /** Base UI's `'always'` (first row highlighted as soon as the list shows); the Root's type only lists booleans. */
                autoHighlight={"always" as unknown as boolean}
                highlightItemOnHover
            >
                <div className="flex shrink-0 flex-col gap-2 border-border border-b p-2">
                    <div className="relative">
                        <Search
                            className="-translate-y-1/2 pointer-events-none absolute start-2.5 top-1/2 size-4 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Combobox.Input
                            ref={inputRef}
                            placeholder={step === null ? t("searchPlaceholder") : t("versionsPlaceholder")}
                            aria-label={t("searchLabel")}
                            autoComplete="off"
                            spellCheck={false}
                            onKeyDown={onKeyDown}
                            className={cn(
                                "flex h-9 w-full min-w-0 rounded-md border border-input bg-field ps-8 pe-16 text-ui outline-none",
                                "placeholder:text-faint hover:border-input-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                                "disabled:opacity-60 pointer-coarse:text-base",
                            )}
                        />
                        <span className="-translate-y-1/2 absolute end-1 top-1/2 flex items-center gap-0.5">
                            <span className="grid size-6 place-items-center" aria-hidden="true">
                                {step === null && search.isSearching && !firstLoad ? (
                                    <Spinner size="sm" className="text-muted-foreground" />
                                ) : null}
                            </span>
                            <IconButton
                                type="button"
                                variant="ghost"
                                size="xs"
                                aria-label={t("clearSearch")}
                                tabIndex={-1}
                                className={cn((step === null ? query : versionQuery) === "" && "invisible")}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                    (step === null ? setQuery : setVersionQuery)("");
                                    inputRef.current?.focus();
                                }}
                            >
                                <X aria-hidden="true" />
                            </IconButton>
                        </span>
                    </div>
                    {step === null ? (
                        <FilterBar
                            filters={filters}
                            onChange={setFilters}
                            total={total}
                            counting={search.isSearching || firstLoad}
                        />
                    ) : (
                        <div className="flex h-7 items-center gap-1.5">
                            <IconButton type="button" variant="ghost" size="xs" aria-label={t("back")} onClick={back}>
                                <ArrowStart aria-hidden="true" />
                            </IconButton>
                            <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground" title={step.name}>
                                {t("versionsOf", { name: step.name })}
                            </span>
                        </div>
                    )}
                </div>

                <div className="relative min-h-0 flex-1">
                    <div
                        aria-hidden="true"
                        className={cn(
                            "pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden",
                            !(step === null && search.isPlaceholderData) && "invisible",
                        )}
                    >
                        <div className="h-full w-full animate-pulse bg-border-strong motion-reduce:animate-none" />
                    </div>
                    <Combobox.List
                        ref={listRef}
                        aria-busy={firstLoad || undefined}
                        aria-multiselectable={(mode === "select" && multiple) || undefined}
                        className={cn(
                            "h-full overflow-y-auto overscroll-contain p-1 outline-none transition-opacity",
                            step === null && search.isPlaceholderData && "opacity-70",
                        )}
                    >
                        {step === null ? (
                            <>
                                {showRecents ? (
                                    <Combobox.Group>
                                        <GroupLabel>{t("groups.recent")}</GroupLabel>
                                        {recentRows.map((row) =>
                                            row.status === "ready" ? (
                                                <ProductOption
                                                    key={`r-${row.id}`}
                                                    product={row.row}
                                                    index={indexOf.get(productValue(row.id)) ?? 0}
                                                    query=""
                                                    mode={mode}
                                                    multiple={multiple}
                                                    selected={selectedSet.has(row.id)}
                                                    added={added.get(row.id) ?? 0}
                                                    reason={productReason(row.row)}
                                                    drills={mode === "add" && variations && hasVersions(row.row)}
                                                />
                                            ) : row.status === "loading" ? (
                                                <SkeletonRow key={`r-${row.id}`} />
                                            ) : null,
                                        )}
                                    </Combobox.Group>
                                ) : null}
                                {firstLoad ? (
                                    <>
                                        <div aria-hidden="true" className={LABEL_HEIGHT_CLASS} />
                                        <SkeletonRows />
                                    </>
                                ) : null}
                                {failed ? <ErrorState onRetry={() => void search.refetch()} /> : null}
                                {!firstLoad && !failed && results.length === 0 && !showRecents && !search.isSearching ? (
                                    <NoResults query={search.settledQuery} filters={filters} onFiltersChange={setFilters} />
                                ) : null}
                                {results.length > 0 ? (
                                    <Combobox.Group>
                                        {/**
                                         * Always one label row of the same height (best sellers, the
                                         * filtered list, results, or the typo note), so the rows under
                                         * it never move when a search answers.
                                         */}
                                        <GroupLabel>{resultsLabel()}</GroupLabel>
                                        {results.map((row) => (
                                            <ProductOption
                                                key={row.id}
                                                product={row}
                                                index={indexOf.get(productValue(row.id)) ?? 0}
                                                query={search.settledQuery}
                                                mode={mode}
                                                multiple={multiple}
                                                selected={selectedSet.has(row.id)}
                                                added={added.get(row.id) ?? 0}
                                                reason={productReason(row)}
                                                drills={mode === "add" && variations && hasVersions(row)}
                                            />
                                        ))}
                                    </Combobox.Group>
                                ) : null}
                                {isFetchingNextPage ? <SkeletonRows count={2} /> : null}
                                <div ref={sentinelRef} aria-hidden="true" className="h-px" />
                            </>
                        ) : (
                            <>
                                {versions.isPending ? (
                                    <SkeletonRows count={Math.min(step.variationCount, SKELETON_ROWS)} />
                                ) : null}
                                {versions.isError ? <ErrorState onRetry={() => void versions.refetch()} /> : null}
                                {versions.data && shownVersions.length === 0 ? <NoResults query={versionQuery} /> : null}
                                {shownVersions.map((variation) => (
                                    <VariationOption
                                        key={variation.id}
                                        variation={variation}
                                        index={indexOf.get(variationValue(variation.id)) ?? 0}
                                        fallback={variation.sku ?? t("versionNumber", { id: String(variation.id) })}
                                        reason={
                                            unavailable?.(step, variation) ??
                                            (variation.status === "active" ? null : t("reasons.inactive"))
                                        }
                                    />
                                ))}
                            </>
                        )}
                    </Combobox.List>
                </div>
                <Combobox.Status className="sr-only">{statusText}</Combobox.Status>
            </Combobox.Root>

            <PanelFooter>
                <span className="hidden min-w-0 flex-1 items-center gap-3 overflow-hidden whitespace-nowrap pointer-fine:flex">
                    <KeyHint keys="Up+Down" label={t("hints.move")} />
                    <KeyHint
                        keys="Enter"
                        label={mode === "add" ? t("hints.add") : multiple ? t("hints.toggle") : t("hints.pick")}
                    />
                    {mode === "add" && variations ? (
                        <KeyHint keys={dir === "rtl" ? "Left" : "Right"} label={t("hints.versions")} />
                    ) : null}
                    <KeyHint keys="Mod+Enter" label={t("hints.done")} />
                    <KeyHint keys="Esc" label={step === null ? t("hints.close") : t("hints.back")} />
                </span>
                <span className="flex flex-1 items-center justify-end gap-2 pointer-fine:flex-none">
                    {mode === "select" && multiple ? (
                        <span className="whitespace-nowrap text-meta text-muted-foreground tabular-nums">
                            {t("selectedCount", { count: selected.length, formatted: formatNumber(selected.length, locale) })}
                        </span>
                    ) : null}
                    <Button
                        type="button"
                        variant={mode === "select" && multiple ? "primary" : "secondary"}
                        size="xs"
                        className={cn(sheet && "h-9 min-w-24")}
                        onClick={onDone}
                    >
                        {t("done")}
                    </Button>
                </span>
            </PanelFooter>
        </PanelFrame>
    );
}

const NO_IDS: number[] = [];

/** What the merchant typed, isolated inside a translated sentence (a Latin SKU in Persian copy). */
function bdi(chunks: ReactNode) {
    return <bdi dir="auto">{chunks}</bdi>;
}

function GroupLabel({ children }: { children: ReactNode }) {
    return (
        <Combobox.GroupLabel className={cn("flex items-end px-2 pb-1 font-medium text-faint text-micro", LABEL_HEIGHT_CLASS)}>
            {children}
        </Combobox.GroupLabel>
    );
}

const OPTION_CLASS = cn(
    "flex w-full cursor-default items-center gap-3 rounded-md px-2 text-start outline-none select-none",
    ROW_HEIGHT_CLASS,
    "data-[highlighted]:bg-accent data-[disabled]:cursor-not-allowed",
);

interface ProductOptionProps {
    index: number;
    product: PickerProduct;
    query: string;
    mode: "select" | "add";
    multiple: boolean;
    selected: boolean;
    added: number;
    reason: string | null;
    drills: boolean;
}

function ProductOption({ index, product, query, mode, multiple, selected, added, reason, drills }: ProductOptionProps) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    let aside: ReactNode;
    if (reason !== null) aside = <span className="text-muted-foreground">{reason}</span>;
    else if (mode === "add" && added > 0 && !drills)
        aside = <span className="text-muted-foreground">{t("added", { count: formatNumber(added, locale) })}</span>;
    return (
        <Combobox.Item
            value={productValue(product.id)}
            index={index}
            disabled={reason !== null}
            aria-selected={mode === "select" ? selected : undefined}
            className={cn(OPTION_CLASS, selected && "bg-selected data-[highlighted]:bg-selected-hover")}
        >
            {mode === "select" && multiple ? <CheckMark checked={selected} disabled={reason !== null} /> : null}
            <span className={cn("flex min-w-0 flex-1 items-center gap-3", reason !== null && "opacity-60")}>
                <ProductRowBody product={product} query={query} aside={aside} />
            </span>
            {drills ? <ChevronEnd className="size-4 shrink-0 text-faint" aria-label={t("hasVersions")} /> : null}
            {mode === "select" && !multiple && selected ? (
                <Check className="size-4 shrink-0 text-link" aria-hidden="true" />
            ) : null}
        </Combobox.Item>
    );
}

function VariationOption({
    index,
    variation,
    fallback,
    reason,
}: {
    index: number;
    variation: PickerVariation;
    fallback: string;
    reason: string | null;
}) {
    return (
        <Combobox.Item value={variationValue(variation.id)} index={index} disabled={reason !== null} className={OPTION_CLASS}>
            <span className={cn("flex min-w-0 flex-1 items-center gap-3", reason !== null && "opacity-60")}>
                <VariationRowBody
                    variation={variation}
                    fallback={fallback}
                    aside={reason === null ? undefined : <span className="text-muted-foreground">{reason}</span>}
                />
            </span>
        </Combobox.Item>
    );
}

/** The multi-select tick: the control's own visual (Base UI marks the option `aria-selected`). */
function CheckMark({ checked, disabled }: { checked: boolean; disabled: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-4 shrink-0 place-items-center rounded-[4px] border",
                checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-field",
                disabled && "opacity-50",
            )}
        >
            {checked ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
    );
}

function SkeletonRow() {
    return (
        <div aria-hidden="true" className={cn("flex items-center gap-3 px-2", ROW_HEIGHT_CLASS)}>
            <SkeletonRowBody />
        </div>
    );
}

function SkeletonRows({ count = SKELETON_ROWS }: { count?: number }) {
    return (
        <>
            {Array.from({ length: Math.max(1, count) }, (_, index) => (
                <SkeletonRow key={index} />
            ))}
        </>
    );
}

interface FilterBarProps {
    filters: PickerFilters;
    onChange: (next: PickerFilters) => void;
    total: number;
    counting: boolean;
}

/** Compact filters: in stock, published, a category (with its sub-categories); the count at the end. */
function FilterBar({ filters, onChange, total, counting }: FilterBarProps) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    const categories = useCategoriesTree();
    const options = useMemo(() => categoryOptions(categories.data ?? [], locale), [categories.data, locale]);
    const NONE = "all";
    return (
        <div role="toolbar" aria-label={t("filters.label")} className="flex h-7 items-center gap-1.5">
            <FilterChip pressed={filters.inStock} onClick={() => onChange({ ...filters, inStock: !filters.inStock })}>
                {t("filters.inStock")}
            </FilterChip>
            <FilterChip
                pressed={filters.status === "publish"}
                onClick={() => onChange({ ...filters, status: filters.status === "publish" ? "any" : "publish" })}
            >
                {t("filters.published")}
            </FilterChip>
            <Select
                value={filters.categoryId === null ? NONE : String(filters.categoryId)}
                onValueChange={(value) =>
                    onChange({ ...filters, categoryId: value === NONE || typeof value !== "string" ? null : Number(value) })
                }
            >
                <SelectTrigger
                    aria-label={t("filters.category")}
                    className={cn(
                        "h-6 w-auto min-w-0 max-w-40 gap-1 rounded-md px-2 text-meta",
                        filters.categoryId === null ? "text-muted-foreground" : "bg-selected text-foreground",
                    )}
                >
                    <SelectValue>
                        {(value) =>
                            value === NONE || value === null
                                ? t("filters.anyCategory")
                                : (options.find((option) => String(option.id) === value)?.name ?? t("filters.anyCategory"))
                        }
                    </SelectValue>
                </SelectTrigger>
                <SelectContent className="max-h-72">
                    <SelectItem value={NONE}>{t("filters.anyCategory")}</SelectItem>
                    {options.map((option) => (
                        <SelectItem key={option.id} value={String(option.id)}>
                            <span style={{ paddingInlineStart: `${option.depth * 0.75}rem` }}>{option.name}</span>
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <span className="ms-auto whitespace-nowrap text-faint text-micro tabular-nums" aria-hidden="true">
                {counting ? "" : t("count", { count: total, formatted: formatNumber(total, locale) })}
            </span>
        </div>
    );
}

function FilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            aria-pressed={pressed}
            onClick={onClick}
            className={cn(
                "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-meta outline-none transition-colors",
                "focus-visible:ring-2 focus-visible:ring-ring/40",
                pressed
                    ? "border-border-strong bg-selected text-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
        >
            {pressed ? <Check className="size-3" aria-hidden="true" /> : null}
            {children}
        </button>
    );
}

interface CategoryOption {
    id: number;
    name: string;
    depth: number;
}

/** Categories in tree order (parents before their children), with their depth for indenting. */
function categoryOptions(
    rows: ReadonlyArray<{ id: number; parentId: number | null; name: Record<string, string> | string }>,
    locale: Locale,
): CategoryOption[] {
    const label = (name: Record<string, string> | string) => (typeof name === "string" ? name : (name[locale] ?? name.fa ?? ""));
    const children = new Map<number | null, typeof rows>();
    for (const row of rows) {
        const parent = row.parentId !== null && rows.some((other) => other.id === row.parentId) ? row.parentId : null;
        children.set(parent, [...(children.get(parent) ?? []), row]);
    }
    const out: CategoryOption[] = [];
    const walk = (parent: number | null, depth: number) => {
        for (const row of children.get(parent) ?? []) {
            out.push({ id: row.id, name: label(row.name), depth });
            if (depth < 6) walk(row.id, depth + 1);
        }
    };
    walk(null, 0);
    return out;
}

function KeyHint({ keys, label }: { keys: string; label: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <Kbd keys={keys} size="sm" />
            {label}
        </span>
    );
}

interface NoResultsProps {
    query: string;
    /** The panel's filters, named as removable chips when they are what hides everything. */
    filters?: PickerFilters;
    onFiltersChange?: (next: PickerFilters) => void;
}

/**
 * Nothing matched: the shared empty state at its inline size (`no-results` with the query named and
 * each active filter removable, or `first-use` for a shop with no products).
 */
function NoResults({ query, filters, onFiltersChange }: NoResultsProps) {
    const t = useTranslations("ProductPicker");
    const chips: EmptyFilterChip[] = [];
    if (filters !== undefined && onFiltersChange !== undefined) {
        if (filters.inStock)
            chips.push({
                key: "inStock",
                label: t("filters.inStock"),
                onRemove: () => onFiltersChange({ ...filters, inStock: false }),
            });
        if (filters.status !== "any")
            chips.push({
                key: "status",
                label: t("filters.published"),
                onRemove: () => onFiltersChange({ ...filters, status: "any" }),
            });
        if (filters.categoryId !== null)
            chips.push({
                key: "category",
                label: t("filters.category"),
                onRemove: () => onFiltersChange({ ...filters, categoryId: null }),
            });
    }
    const filtered = chips.length > 0;
    return (
        <EmptyState
            size="inline"
            intent={query === "" && !filtered ? "first-use" : "no-results"}
            icon={SearchX}
            className="h-full"
            title={query === "" ? t("empty.none") : t.rich("empty.title", { query, q: bdi })}
            description={filtered ? t("empty.filtered") : t("empty.hint")}
            filters={chips}
            action={
                filtered && onFiltersChange !== undefined
                    ? { label: t("filters.clear"), onClick: () => onFiltersChange(DEFAULT_PICKER_FILTERS) }
                    : undefined
            }
        />
    );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations("ProductPicker");
    return (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-ui">
            <TriangleAlert className="size-5 text-danger" aria-hidden="true" />
            <p className="text-muted-foreground">{t("error")}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw aria-hidden="true" />
                {t("retry")}
            </Button>
        </div>
    );
}
