"use client";

import { foldSearchText } from "@raayti/links";
import {
    activeSection,
    buildGridLayout,
    type GridLayout,
    type GridSection,
    gridKey,
    moveInGrid,
    moveTab,
    readRecentIcons,
    rememberRecentIcon,
    searchIcons,
    sectionScrollTop,
    selectCategories,
} from "@raayti/shared/icon-catalogue";
import { lucideIconCatalogue } from "@raayti/shared/icon-catalogue/data";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useLocale, useTranslations } from "next-intl";
import {
    type KeyboardEvent,
    type ReactNode,
    useCallback,
    useDeferredValue,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Check, CircleSlash, History, Search, Sparkles } from "#/icons";
import { CatalogueIcon } from "#/icons/lucide-catalogue";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import { ICON_PICKER_BOX_CLASS } from "./icon-picker-box";

/** Grid columns, and the fixed row heights the virtualiser and the scroll-spy share. */
const METRICS = { columns: 8, headingHeight: 28, rowHeight: 40 } as const;

/** One section as the panel shows it: what the grid lays out plus its tab and heading. */
interface PanelSection extends GridSection {
    title: string;
    tab: ReactNode;
}

/** Copy a host may override; each defaults to the `IconPicker` messages. */
export interface IconPickerLabels {
    searchPlaceholder: string;
    /** Heading and tab tooltip of the `suggestions` section. */
    suggested: string;
    /** The footer's «بدون آیکون» button (with `allowClear`). */
    clear: string;
}

export interface IconPickerProps {
    /** The current pick (a lucide kebab-case name), or `null` for none. */
    value: string | null;
    /** Called with the picked name, or `null` from the «بدون آیکون» button. */
    onChange: (icon: string | null) => void;
    /** Icons the host suggests for this context, shown first (unknown names are dropped). */
    suggestions?: readonly string[];
    /** Category ids to browse, in this order (`lucide-icon-categories.ts`); all by default. Search still covers every icon. */
    categories?: readonly string[];
    /** Namespace of the «اخیراً استفاده‌شده» list, so each host remembers its own picks. */
    recentKey?: string;
    /** Show the footer's «بدون آیکون» button. Default `true`. */
    allowClear?: boolean;
    labels?: Partial<IconPickerLabels>;
    /** Focus the search on mount (the popover case). Default `true`. */
    autoFocus?: boolean;
    className?: string;
}

/**
 * THE lucide icon picker: the whole catalogue browsed like an emoji picker (owner, 2026-12-03:
 * "have categories of icons … so users can see all of the icons rather than searching"). Use it
 * through `IconField` (trigger + popover); render it bare only when a host owns its own popup.
 *
 * Anatomy, top to bottom, in a fixed box so nothing shifts: the search field; one icon tab per
 * section (recent, suggested, then lucide's categories in a shop's order), underlined when active;
 * one virtualised grid of every icon under sticky section headings; a footer naming the highlighted
 * icon, with «بدون آیکون» at its end. Scrolling moves the active tab and a tab click scrolls to its
 * section. Typing swaps the sections for one ranked result list («N نتیجه»). Focus stays in the
 * search field until ↓ moves it into the grid, a listbox driven by `aria-activedescendant`: arrows
 * (RTL-aware), Home / End, Page Up / Down, Enter picks; ↑ from the first row returns to the search.
 * Esc closes (the popover's own handling). The rules (search, layout, scroll-spy, keys, recents)
 * are the React-free `@raayti/shared/icon-catalogue`.
 *
 * Hand-rolled rather than Base UI Tabs / Autocomplete: the tabs are scroll anchors over one list,
 * not panels, and Base UI's grid list cannot virtualise ~2,150 icons. Heavy (it binds the generated
 * categories and tags): import it lazily, as `IconField` does.
 */
export function IconPicker({
    value,
    onChange,
    suggestions: suggested = [],
    categories: categoryIds,
    recentKey = "default",
    allowClear = true,
    labels,
    autoFocus = true,
    className,
}: IconPickerProps) {
    const t = useTranslations("IconPicker");
    const locale = useLocale();
    const baseId = useId();
    const rtl = locale === "fa";
    const catalogue = lucideIconCatalogue(foldSearchText);
    const known = useMemo(() => new Set(catalogue.names), [catalogue]);
    const label = {
        searchPlaceholder: labels?.searchPlaceholder ?? t("searchPlaceholder"),
        suggested: labels?.suggested ?? t("suggested"),
        clear: labels?.clear ?? t("clear"),
    };

    const [query, setQuery] = useState("");
    const deferredQuery = useDeferredValue(query);
    const searching = deferredQuery.trim() !== "";
    const results = useMemo(() => searchIcons(catalogue.search, deferredQuery), [catalogue, deferredQuery]);
    const [recent] = useState(() => readRecentIcons(recentKey, known));
    const suggestions = useMemo(() => [...new Set(suggested)].filter((name) => known.has(name)), [suggested, known]);
    const browseCategories = useMemo(() => selectCategories(catalogue.categories, categoryIds), [catalogue, categoryIds]);

    /** The browse view's sections, which are also the tabs (kept while a search replaces the grid). */
    const browse = useMemo<PanelSection[]>(() => {
        const out: PanelSection[] = [];
        if (recent.length > 0) {
            out.push({ id: "recent", title: t("recent"), tab: <History aria-hidden="true" className="size-4" />, items: recent });
        }
        if (suggestions.length > 0) {
            out.push({
                id: "suggested",
                title: label.suggested,
                tab: <Sparkles aria-hidden="true" className="size-4" />,
                items: suggestions,
            });
        }
        for (const category of browseCategories) {
            out.push({
                id: category.id,
                title: locale === "fa" ? category.fa : category.en,
                tab: <CatalogueIcon name={category.icon} aria-hidden="true" className="size-4" fallback={<TabFallback />} />,
                items: category.icons,
            });
        }
        return out;
    }, [recent, suggestions, browseCategories, locale, t, label.suggested]);
    const sections = useMemo<PanelSection[]>(
        () =>
            searching
                ? [
                      {
                          id: "results",
                          title: t("resultCount", { count: formatNumber(results.length, locale === "fa" ? "fa" : "en") }),
                          tab: null,
                          items: results,
                      },
                  ]
                : browse,
        [searching, results, browse, locale, t],
    );
    const tabs = browse;

    const layout = useMemo<GridLayout>(() => buildGridLayout(sections, METRICS), [sections]);

    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const tabListRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(0);
    const [pinned, setPinned] = useState<{ section: number; scrollTop: number } | null>(null);
    const active = searching ? -1 : activeSection(layout, scrollTop, viewportHeight, pinned);
    const [highlight, setHighlight] = useState(-1);
    const [gridFocused, setGridFocused] = useState(false);
    /** A tab clicked mid-search clears the query; its scroll waits for the browse layout. */
    const pendingTab = useRef<string | null>(null);

    /** The search is the first focus, once the lazily loaded panel mounts inside the open popover. */
    useEffect(() => {
        if (autoFocus) inputRef.current?.focus();
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- only on mount
    }, []);

    useLayoutEffect(() => {
        const element = scrollRef.current;
        if (!element) return;
        setViewportHeight(element.clientHeight);
        const observer = new ResizeObserver(() => setViewportHeight(element.clientHeight));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    /** A new result set starts at the top with its best match highlighted, so Enter picks it. */
    useLayoutEffect(() => {
        setHighlight(searching && layout.cells.length > 0 ? 0 : -1);
        setPinned(null);
        if (pendingTab.current !== null && !searching) {
            const section = sections.findIndex((entry) => entry.id === pendingTab.current);
            pendingTab.current = null;
            if (section !== -1) {
                scrollToSection(section);
                return;
            }
        }
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
        setScrollTop(0);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs once per layout; scrollToSection reads the same layout
    }, [layout]);

    // oxlint-disable-next-line react/incompatible-library -- the window is read fresh from the virtualizer on every render
    const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
        count: layout.rows.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (index) => layout.heights[index] ?? METRICS.rowHeight,
        overscan: 4,
        scrollPaddingStart: METRICS.headingHeight,
        rangeExtractor: (range) => {
            const sticky = stickyHeadingRow(layout, range.startIndex);
            const rows = defaultRangeExtractor(range);
            return sticky === -1 || rows.includes(sticky) ? rows : [sticky, ...rows];
        },
    });
    const stickyRow = stickyHeadingRow(layout, virtualizer.range?.startIndex ?? 0);

    function scrollToSection(section: number) {
        const element = scrollRef.current;
        if (!element) return;
        const target = sectionScrollTop(layout, section, element.clientHeight);
        element.scrollTop = target;
        setScrollTop(target);
        setPinned({ section, scrollTop: target });
    }

    /** Keep the active tab in view as the scroll-spy moves it. */
    useEffect(() => {
        if (active < 0) return;
        const tab = tabListRef.current?.querySelector<HTMLElement>(`[data-tab-index="${active}"]`);
        tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [active]);

    const pick = useCallback(
        (name: string | null) => {
            if (name !== null) rememberRecentIcon(recentKey, name, known);
            onChange(name);
        },
        [known, onChange, recentKey],
    );

    const moveHighlightTo = (index: number) => {
        setHighlight(index);
        const cell = layout.cells[index];
        if (cell) virtualizer.scrollToIndex(cell.row, { align: "auto" });
    };

    const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Enter" || event.key === " ") {
            const cell = layout.cells[highlight];
            if (cell) {
                event.preventDefault();
                pick(cell.name);
            }
            return;
        }
        const move = gridKey(event.key, { rtl, ctrl: event.ctrlKey || event.metaKey });
        if (move === null) {
            /** Typing in the grid goes back to the search field, keystroke included. */
            if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) inputRef.current?.focus();
            return;
        }
        event.preventDefault();
        const pageRows = Math.max(1, Math.floor(viewportHeight / METRICS.rowHeight) - 1);
        const next = moveInGrid(layout, highlight, move, pageRows);
        if (next === null) {
            inputRef.current?.focus();
            return;
        }
        moveHighlightTo(next);
    };

    const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "ArrowDown" && layout.cells.length > 0) {
            event.preventDefault();
            moveHighlightTo(highlight >= 0 ? highlight : 0);
            scrollRef.current?.focus();
        } else if (event.key === "Enter") {
            const cell = layout.cells[highlight];
            if (cell) {
                event.preventDefault();
                pick(cell.name);
            }
        }
    };

    const onTabActivate = (index: number) => {
        const id = tabs[index]?.id;
        if (id === undefined) return;
        if (searching || query !== "") {
            pendingTab.current = id;
            setQuery("");
            return;
        }
        scrollToSection(index);
    };

    const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        const next = moveTab(index, tabs.length, event.key, rtl);
        if (next === null) return;
        event.preventDefault();
        tabListRef.current?.querySelector<HTMLElement>(`[data-tab-index="${next}"]`)?.focus();
        onTabActivate(next);
    };

    const preview = layout.cells[highlight]?.name ?? value;
    const previewSection = layout.cells[highlight] ? sections[layout.cells[highlight]!.section] : undefined;
    const gridId = `${baseId}-grid`;
    const rovingTab = active >= 0 ? active : 0;

    return (
        <div className={cn(ICON_PICKER_BOX_CLASS, "flex flex-col", className)}>
            <div className="relative p-3 pb-2">
                <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute start-5.5 top-[calc(50%+0.125rem)] size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                    ref={inputRef}
                    type="text"
                    enterKeyHint="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={onInputKeyDown}
                    placeholder={label.searchPlaceholder}
                    aria-label={label.searchPlaceholder}
                    aria-controls={gridId}
                    autoComplete="off"
                    spellCheck={false}
                    dir={query.length > 0 ? "auto" : undefined}
                    className="h-9 w-full rounded-md border border-input bg-field ps-8 pe-3 text-ui outline-none placeholder:text-start placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring"
                />
            </div>

            <div
                ref={tabListRef}
                role="tablist"
                aria-label={t("categories")}
                className="flex shrink-0 overflow-x-auto border-border border-b px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {tabs.map((tab, index) => (
                    <Tooltip key={tab.id}>
                        <TooltipTrigger
                            render={
                                <button
                                    type="button"
                                    role="tab"
                                    data-tab-index={index}
                                    aria-selected={index === active}
                                    aria-controls={gridId}
                                    aria-label={tab.title}
                                    tabIndex={index === rovingTab ? 0 : -1}
                                    onClick={() => onTabActivate(index)}
                                    onKeyDown={(event) => onTabKeyDown(event, index)}
                                    className={cn(
                                        "relative grid h-9 w-8 shrink-0 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                                        index === active && "text-foreground",
                                    )}
                                />
                            }
                        >
                            {tab.tab}
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "absolute inset-x-1.5 bottom-0 h-0.5 rounded-full",
                                    index === active ? "bg-foreground" : "bg-transparent",
                                )}
                            />
                        </TooltipTrigger>
                        <TooltipContent>{tab.title}</TooltipContent>
                    </Tooltip>
                ))}
            </div>

            <div
                ref={scrollRef}
                id={gridId}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a virtualised 2D grid of glyph options driven by aria-activedescendant; a native select cannot draw it
                role="listbox"
                aria-label={t("label")}
                tabIndex={0}
                aria-activedescendant={highlight >= 0 && layout.cells[highlight] ? `${baseId}-cell-${highlight}` : undefined}
                onKeyDown={onGridKeyDown}
                onFocus={() => setGridFocused(true)}
                onBlur={() => setGridFocused(false)}
                onScroll={(event) => {
                    const next = event.currentTarget.scrollTop;
                    setScrollTop(next);
                    if (pinned && Math.abs(pinned.scrollTop - next) > 1) setPinned(null);
                }}
                className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 outline-none"
            >
                {layout.cells.length === 0 ? (
                    <p className="py-10 text-center text-muted-foreground text-ui">{t("noMatches")}</p>
                ) : (
                    <div className="relative w-full" style={{ height: layout.totalHeight }}>
                        {virtualizer.getVirtualItems().map((item) => {
                            const row = layout.rows[item.index];
                            if (!row) return null;
                            if (row.kind === "heading") {
                                const sticky = item.index === stickyRow;
                                return (
                                    <div
                                        key={item.key}
                                        role="presentation"
                                        className={cn(
                                            "inset-x-0 top-0 z-10 flex items-center bg-popover px-1 font-medium text-meta text-muted-foreground",
                                            sticky ? "sticky" : "absolute",
                                        )}
                                        style={{
                                            height: METRICS.headingHeight,
                                            transform: sticky ? undefined : `translateY(${item.start}px)`,
                                        }}
                                    >
                                        {sections[row.section]?.title}
                                    </div>
                                );
                            }
                            return (
                                <div
                                    key={item.key}
                                    role="presentation"
                                    className="absolute inset-x-0 top-0 grid grid-cols-8"
                                    style={{ height: METRICS.rowHeight, transform: `translateY(${item.start}px)` }}
                                >
                                    {row.items.map((name, col) => {
                                        const index = row.start + col;
                                        return (
                                            <IconCell
                                                key={index}
                                                id={`${baseId}-cell-${index}`}
                                                name={name}
                                                highlighted={index === highlight}
                                                focusRing={gridFocused && index === highlight}
                                                selected={name === value}
                                                onPick={pick}
                                                onHover={() => setHighlight(index)}
                                            />
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className="flex h-11 shrink-0 items-center gap-2 border-border border-t px-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                    {preview ? (
                        <CatalogueIcon name={preview} aria-hidden="true" className="size-4" fallback={<TabFallback />} />
                    ) : (
                        <CircleSlash aria-hidden="true" className="size-4 text-muted-foreground" />
                    )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-1 text-foreground text-ui">
                        {preview ? (
                            <bdi dir="ltr" className="truncate">
                                {preview}
                            </bdi>
                        ) : (
                            <span className="truncate text-muted-foreground">{t("hoverHint")}</span>
                        )}
                        {preview && preview === value ? (
                            <Check aria-label={t("current")} className="size-3.5 shrink-0 text-selected-foreground" />
                        ) : null}
                    </span>
                    {previewSection && !searching ? (
                        <span className="truncate text-faint text-micro">{previewSection.title}</span>
                    ) : null}
                </span>
                {allowClear ? (
                    <button
                        type="button"
                        onClick={() => pick(null)}
                        aria-pressed={value === null}
                        className={cn(
                            "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-meta outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            value === null
                                ? "border-selected-edge bg-selected text-foreground"
                                : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                        )}
                    >
                        <CircleSlash aria-hidden="true" className="size-3.5" />
                        {label.clear}
                    </button>
                ) : null}
            </div>
        </div>
    );
}

/** The heading row that sticks at the top while `row` is the first row in view. */
function stickyHeadingRow(layout: GridLayout, row: number): number {
    const section = layout.rows[Math.max(0, row)]?.section;
    return section === undefined ? -1 : (layout.sectionRows[section] ?? -1);
}

function TabFallback() {
    return <span aria-hidden="true" className="inline-block size-4" />;
}

function IconCell({
    id,
    name,
    highlighted,
    focusRing,
    selected,
    onPick,
    onHover,
}: {
    id: string;
    name: string;
    highlighted: boolean;
    focusRing: boolean;
    selected: boolean;
    onPick: (name: string) => void;
    onHover: () => void;
}) {
    return (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the listbox above takes the keys (arrows, Enter) through aria-activedescendant
        <div
            id={id}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option of the custom listbox above; focus stays on the listbox
            role="option"
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            aria-selected={selected}
            aria-label={name}
            onClick={() => onPick(name)}
            onPointerMove={highlighted ? undefined : onHover}
            className={cn(
                "m-0.5 grid cursor-default select-none place-items-center rounded-md border border-transparent text-foreground",
                highlighted && "bg-accent text-accent-foreground",
                selected && "border-selected-edge bg-selected text-selected-foreground",
                focusRing && "ring-2 ring-ring",
            )}
        >
            <CatalogueIcon
                name={name}
                aria-hidden="true"
                className="size-5"
                fallback={<span aria-hidden="true" className="size-5" />}
            />
        </div>
    );
}
