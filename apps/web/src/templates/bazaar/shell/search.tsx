"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight, Clock, LayoutGrid, Search, Tags, TrendingUp, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { useMoney } from "#/components/money";
import { useProductList } from "#/lib/client/use-infinite-products";
import { usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import { ProductCard } from "../product/product-card";
import { ProductImage } from "../product/product-image";
import { Chip, ChipLink } from "../ui/chip";
import { ChevronForward } from "../ui/layout";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING, iconButtonClasses } from "../ui/styles";

import { type SearchBrand, type SearchController, useSearchController } from "./use-search-controller";

const BEST_SELLERS = { sort: "popularity" } as const;

/** What the empty search shows and searches over: the shop's category tree (roots are the "popular" chips). */
export interface SearchData {
    tree: CategoryNode[];
    /** Brands matched by name while typing (optional; no brand rows without it). */
    brands?: SearchBrand[];
}

/** The results list (shared by panel and overlay): idle suggestions, or live rows while typing. */
function SearchResults({
    controller,
    tree,
    listId,
    open,
}: {
    controller: SearchController;
    tree: CategoryNode[];
    listId: string;
    open: boolean;
}) {
    const t = useTranslations("bazaar.shell");
    const { format } = useMoney();
    const { products: bestSellers } = useProductList(BEST_SELLERS, { limit: 6, enabled: open && controller.trimmed.length < 2 });

    if (controller.trimmed.length < 2) {
        const popular = tree.slice(0, 8);
        return (
            <div className="flex flex-col gap-5 py-2">
                {controller.recents.items.length > 0 ? (
                    <section aria-labelledby={`${listId}-recent`} className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <h3 id={`${listId}-recent`} className="flex items-center gap-2 text-body font-bold">
                                <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
                                {t("recentSearches")}
                            </h3>
                            <button
                                type="button"
                                onClick={controller.recents.clear}
                                className={cn("rounded-control px-1 text-body-sm font-medium text-danger-ink", FOCUS_RING)}
                            >
                                {t("clearRecent")}
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {controller.recents.items.map((item) => (
                                <Chip key={item} onClick={() => controller.submit(item)}>
                                    {item}
                                </Chip>
                            ))}
                        </div>
                    </section>
                ) : null}
                {popular.length > 0 ? (
                    <section aria-labelledby={`${listId}-popular`} className="flex flex-col gap-2">
                        <h3 id={`${listId}-popular`} className="flex items-center gap-2 text-body font-bold">
                            <TrendingUp aria-hidden="true" className="size-4 text-muted-foreground" />
                            {t("popularCategories")}
                        </h3>
                        <div className="flex flex-wrap gap-2">
                            {popular.map((node) => (
                                <ChipLink key={node.id} href={node.href} onClick={() => controller.go(node.href)}>
                                    {node.name}
                                </ChipLink>
                            ))}
                        </div>
                    </section>
                ) : null}
                {bestSellers.length > 0 ? (
                    <section aria-labelledby={`${listId}-best`} className="flex flex-col gap-1">
                        <h3 id={`${listId}-best`} className="text-body font-bold">
                            {t("bestSellers")}
                        </h3>
                        <div className="grid grid-cols-1 divide-y divide-divider sm:grid-cols-2 sm:divide-y-0">
                            {bestSellers.map((product, index) => (
                                <ProductCard key={product.id} product={product} variant="ranked" rank={index + 1} />
                            ))}
                        </div>
                    </section>
                ) : null}
            </div>
        );
    }

    const option = (index: number, remember: string | undefined, href: string, content: React.ReactNode, extra?: string) => {
        const selected = index === controller.active;
        return (
            <button
                key={`${index}-${href}`}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                onMouseEnter={() => controller.setActive(index)}
                onClick={() => controller.go(href, remember)}
                className={cn(
                    "flex min-h-13 w-full items-center gap-3 rounded-control px-2 py-1.5 text-start text-body",
                    selected ? "bg-muted" : "hover:bg-muted",
                    extra,
                )}
            >
                {content}
            </button>
        );
    };

    return (
        <div id={listId} role="listbox" aria-label={t("suggestions")} className="flex flex-col py-1">
            {controller.rows.map((row, index) => {
                if (row.kind === "category") {
                    return option(
                        index,
                        undefined,
                        row.href,
                        <>
                            <LayoutGrid aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">
                                {t.rich("inCategory", {
                                    q: controller.trimmed,
                                    category: row.node.name,
                                    b: (chunks) => <b className="font-bold text-accent-ink">{chunks}</b>,
                                })}
                            </span>
                            <ChevronForward className="text-muted-foreground" />
                        </>,
                    );
                }
                if (row.kind === "brand") {
                    return option(
                        index,
                        undefined,
                        row.href,
                        <>
                            <Tags aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">
                                <bdi className="font-bold">{row.brand.label}</bdi>
                                <span className="ms-2 text-body-sm text-muted-foreground">{t("brandLabel")}</span>
                            </span>
                            <ChevronForward className="text-muted-foreground" />
                        </>,
                    );
                }
                if (row.kind === "product") {
                    return option(
                        index,
                        undefined,
                        row.href,
                        <>
                            <span className="relative size-11 shrink-0 overflow-hidden rounded-control bg-surface">
                                <ProductImage src={row.item.image} alt="" sizes="44px" />
                            </span>
                            <bdi className="line-clamp-2 min-w-0 flex-1">{row.item.name}</bdi>
                            {row.item.price !== null ? (
                                <span className="shrink-0 text-body-sm font-bold tabular-nums">{format(row.item.price)}</span>
                            ) : null}
                        </>,
                    );
                }
                return option(
                    index,
                    controller.trimmed,
                    row.href,
                    <>
                        <Search aria-hidden="true" className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{t("allResultsFor", { q: controller.trimmed })}</span>
                        <ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:-scale-x-100" />
                    </>,
                    "font-bold text-accent-ink",
                );
            })}
        </div>
    );
}

function SearchInput({
    controller,
    listId,
    expanded,
    inputRef,
    onFocus,
    focusOnMount,
    className,
}: {
    controller: SearchController;
    listId: string;
    expanded: boolean;
    inputRef?: React.RefObject<HTMLInputElement | null>;
    onFocus?: () => void;
    focusOnMount?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.shell");
    return (
        <form
            role="search"
            onSubmit={(event) => {
                event.preventDefault();
                controller.submit();
            }}
            className={cn(
                "relative flex h-11 items-center rounded-tile bg-muted px-3 focus-within:ring-2 focus-within:ring-ring",
                className,
            )}
        >
            <Search aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the mobile search overlay exists only to type into; focusing it is the expected behaviour
                autoFocus={focusOnMount}
                value={controller.query}
                onChange={(event) => controller.setQuery(event.target.value)}
                onKeyDown={controller.onKeyDown}
                onFocus={onFocus}
                placeholder={t("searchPlaceholder")}
                aria-label={t("search")}
                role="combobox"
                aria-expanded={expanded && controller.rows.length > 0}
                aria-controls={expanded && controller.rows.length > 0 ? listId : undefined}
                aria-autocomplete="list"
                aria-activedescendant={controller.active >= 0 ? `${listId}-${controller.active}` : undefined}
                className="h-full min-w-0 flex-1 bg-transparent px-2 text-body text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {controller.isFetching ? <Spinner className="size-4 text-muted-foreground" /> : null}
            {controller.query ? (
                <button
                    type="button"
                    aria-label={t("clearSearch")}
                    onClick={() => controller.setQuery("")}
                    className={iconButtonClasses({ size: "sm" })}
                >
                    <X aria-hidden="true" className="size-4" />
                </button>
            ) : null}
        </form>
    );
}

/** The query the current page searched for (`/search?q=…`), so the box shows it. */
function useCurrentQuery(): string {
    const pathname = usePathname();
    const params = useSearchParams();
    return pathname === "/search" ? (params.get("q") ?? "") : "";
}

/**
 * Desktop search: a wide pill in the header that opens a dropdown panel under itself on focus —
 * recent + popular chips and best sellers while empty, category and product suggestions while
 * typing. `/` or Ctrl/⌘+K focuses it from anywhere; Esc clears, then closes.
 */
export function SearchPanel({ tree, brands, className }: SearchData & { className?: string }) {
    const listId = useId();
    const [open, setOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const current = useCurrentQuery();
    const controller = useSearchController({
        tree,
        brands,
        onDone: () => {
            setOpen(false);
            inputRef.current?.blur();
        },
    });
    const { setQuery } = controller;

    useEffect(() => {
        setQuery(current);
    }, [current, setQuery]);

    useEffect(() => {
        const onKey = (event: globalThis.KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
            if ((event.key === "/" && !typing) || (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey))) {
                event.preventDefault();
                inputRef.current?.focus();
            }
        };
        const onPointer = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
        };
        /** Tabbing out of the search (input and panel) closes the panel. */
        const onFocusOut = (event: FocusEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.relatedTarget as Node | null)) setOpen(false);
        };
        const root = rootRef.current;
        window.addEventListener("keydown", onKey);
        document.addEventListener("pointerdown", onPointer);
        root?.addEventListener("focusout", onFocusOut);
        return () => {
            window.removeEventListener("keydown", onKey);
            document.removeEventListener("pointerdown", onPointer);
            root?.removeEventListener("focusout", onFocusOut);
        };
    }, []);

    return (
        <div ref={rootRef} className={cn("relative w-full max-w-xl", className)}>
            <SearchInput
                controller={controller}
                listId={listId}
                expanded={open}
                inputRef={inputRef}
                onFocus={() => setOpen(true)}
                className={cn(open && "rounded-b-none bg-surface shadow-popover")}
            />
            {open ? (
                <div className="absolute inset-x-0 top-full z-overlay max-h-[min(70dvh,36rem)] overflow-y-auto rounded-b-tile border-t border-divider bg-surface px-4 pb-4 shadow-popover motion-safe:animate-fade-in">
                    <SearchResults controller={controller} tree={tree} listId={listId} open={open} />
                </div>
            ) : null}
        </div>
    );
}

/**
 * Mobile search: a full-width pill (`variant="home"`, with the shop mark inside) or a compact pill
 * (`variant="compact"`, inner pages) that opens a full-screen overlay with the input focused, the
 * same idle chips and live suggestions as the desktop panel. Back/Esc closes it.
 */
export function SearchOverlay({
    tree,
    brands,
    variant = "home",
    brandSlot,
    className,
}: SearchData & {
    /** `home`: the full-width pill with the shop mark; `compact`: an inner-page pill; `icon`: a bare icon button (PDP toolbar). */
    variant?: "home" | "compact" | "icon";
    brandSlot?: React.ReactNode;
    className?: string;
}) {
    const t = useTranslations("bazaar.shell");
    const listId = useId();
    const [open, setOpen] = useState(false);
    const current = useCurrentQuery();
    const controller = useSearchController({ tree, brands, initialQuery: current, onDone: () => setOpen(false) });
    const { setQuery } = controller;

    useEffect(() => {
        if (open) setQuery(current);
    }, [open, current, setQuery]);

    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
                aria-label={variant === "icon" ? t("search") : undefined}
                className={
                    variant === "icon"
                        ? cn(iconButtonClasses({ size: "lg" }), className)
                        : cn(
                              "flex h-11 min-w-0 flex-1 items-center gap-2 rounded-tile bg-muted px-3 text-start text-body text-muted-foreground",
                              FOCUS_RING,
                              className,
                          )
                }
            >
                <Search aria-hidden="true" className={variant === "icon" ? "size-6" : "size-5 shrink-0"} />
                {variant === "icon" ? null : !current && variant === "home" && brandSlot ? (
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="shrink-0">{t("searchIn")}</span>
                        {brandSlot}
                    </span>
                ) : (
                    <span className="min-w-0 flex-1 truncate">{current || t("searchPlaceholder")}</span>
                )}
                <span className="sr-only">{t("search")}</span>
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Popup className="fixed inset-0 z-overlay flex flex-col bg-surface outline-none transition-opacity duration-150 data-starting-style:opacity-0 data-ending-style:opacity-0">
                    <Dialog.Title className="sr-only">{t("search")}</Dialog.Title>
                    <div className="flex shrink-0 items-center gap-2 border-b border-divider px-2 py-2">
                        <Dialog.Close aria-label={t("closeSearch")} className={iconButtonClasses({ size: "lg" })}>
                            <ArrowRight aria-hidden="true" className="size-5 ltr:-scale-x-100" />
                        </Dialog.Close>
                        <SearchInput controller={controller} listId={listId} expanded focusOnMount className="flex-1" />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-4">
                        <SearchResults controller={controller} tree={tree} listId={listId} open={open} />
                    </div>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
