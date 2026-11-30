"use client";

import { useLocale } from "next-intl";
import { type KeyboardEvent, useCallback, useMemo, useState } from "react";

import { useRecentSearches } from "#/lib/client/use-recent-searches";
import { type Suggestion, useSuggest } from "#/lib/client/use-suggest";
import { useRouter } from "#/lib/i18n/navigation";

import { type CategoryNode, foldText, matchCategories } from "../lib/category-tree";

/** One keyboard-navigable row of the search results. */
export type SearchRow =
    | { kind: "category"; node: CategoryNode; href: string }
    | { kind: "brand"; brand: SearchBrand; href: string }
    | { kind: "product"; item: Suggestion; href: string }
    | { kind: "all"; href: string };

/** A brand the search can suggest (`value` is the `brand=` URL value: slug, else id). */
export interface SearchBrand {
    value: string;
    label: string;
}

/** The listing URL for a brand. */
export function brandHref(brand: Pick<SearchBrand, "value">): string {
    return `/products?brand=${encodeURIComponent(brand.value)}`;
}

/** The search URL for a query. */
export function searchHref(query: string): string {
    return `/search?q=${encodeURIComponent(query.trim())}`;
}

/**
 * The model behind both search surfaces (desktop panel, mobile overlay): the query, debounced
 * product suggestions, category matches over the shop's tree, recent searches, and ↑/↓/Enter/Esc
 * keyboard handling over one flat list of rows. `onDone` closes the surface after navigating.
 */
export function useSearchController({
    tree,
    brands = [],
    initialQuery = "",
    onDone,
}: {
    tree: readonly CategoryNode[];
    /** Brands to match by name ("‹brand›" rows between categories and products). */
    brands?: readonly SearchBrand[];
    initialQuery?: string;
    onDone?: () => void;
}) {
    const router = useRouter();
    const locale = useLocale();
    const [query, setQueryState] = useState(initialQuery);
    const [active, setActive] = useState(-1);
    const recents = useRecentSearches();
    const { data: suggestions, isFetching } = useSuggest(query);
    const trimmed = query.trim();

    const categories = useMemo(() => matchCategories(tree, trimmed, 3), [tree, trimmed]);
    const brandMatches = useMemo(() => {
        const needle = foldText(trimmed);
        if (needle.length < 2) return [];
        return brands.filter((brand) => foldText(brand.label).includes(needle)).slice(0, 2);
    }, [brands, trimmed]);
    const rows = useMemo<SearchRow[]>(() => {
        if (trimmed.length < 2) return [];
        return [
            ...categories.map((node) => ({ kind: "category" as const, node, href: node.href })),
            ...brandMatches.map((brand) => ({ kind: "brand" as const, brand, href: brandHref(brand) })),
            ...suggestions.map((item) => ({ kind: "product" as const, item, href: `/product/${encodeURIComponent(item.slug)}` })),
            { kind: "all" as const, href: searchHref(trimmed) },
        ];
    }, [brandMatches, categories, suggestions, trimmed]);

    const setQuery = useCallback((next: string) => {
        setQueryState(next);
        setActive(-1);
    }, []);

    const go = useCallback(
        (href: string, remember?: string) => {
            if (remember) recents.add(remember);
            onDone?.();
            router.push(href);
        },
        [onDone, recents, router],
    );

    /** Search for `value` (default: the typed query). Blank does nothing. */
    const submit = useCallback(
        (value: string = query) => {
            const q = value.trim();
            if (q === "") return;
            go(searchHref(q), q);
        },
        [go, query],
    );

    const onKeyDown = useCallback(
        (event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "ArrowDown" && rows.length > 0) {
                event.preventDefault();
                setActive((i) => (i + 1) % rows.length);
            } else if (event.key === "ArrowUp" && rows.length > 0) {
                event.preventDefault();
                setActive((i) => (i <= 0 ? rows.length - 1 : i - 1));
            } else if (event.key === "Enter") {
                event.preventDefault();
                const row = rows[active];
                if (row) go(row.href, row.kind === "all" ? trimmed : undefined);
                else submit();
            } else if (event.key === "Escape") {
                if (query !== "") setQuery("");
                else onDone?.();
            }
        },
        [active, go, onDone, query, rows, setQuery, submit, trimmed],
    );

    return { query, setQuery, trimmed, rows, active, setActive, isFetching, recents, submit, go, onKeyDown, locale };
}

export type SearchController = ReturnType<typeof useSearchController>;
