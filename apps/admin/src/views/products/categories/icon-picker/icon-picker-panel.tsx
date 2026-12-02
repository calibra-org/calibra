"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { ScrollArea } from "#/components/ui/scroll-area";
import { CircleSlash, Search } from "#/icons";
import { CatalogueIcon } from "#/icons/lucide-catalogue";
import { LUCIDE_ICON_NAMES } from "#/icons/lucide-icon-names";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import { ICON_GRID_LIMIT, searchIcons, suggestedIcons } from "./icon-search";

/** Grid columns — also the row length Base UI's grid navigation moves by on ↑ / ↓. */
const COLUMNS = 8;

/** The "no icon" cell's value; never a lucide name (those are kebab-case lower-case). */
const NONE = "__none__";

interface IconGroup {
    value: "suggested" | "all";
    items: string[];
}

export interface IconPickerPanelProps {
    /** The current pick, or `null` for none (automatic). */
    value: string | null;
    /** The category's name in the editing locale — drives the "suggested" row. */
    categoryName: string;
    locale: "fa" | "en";
    onSelect: (icon: string | null) => void;
}

/**
 * The searchable lucide catalogue behind the category icon field, on Base UI's inline
 * Autocomplete in `grid` mode: typing filters, arrow keys move through the grid (↑ / ↓ by a row),
 * Enter picks the highlighted icon. Filtering is ours (`filter={null}` + {@link searchIcons}) so
 * fa/en commerce keywords match too. This module is a lazy chunk with the full name list, only
 * loaded once the picker opens. Each cell is a `CatalogueIcon` drawn from the one shared geometry
 * chunk (already loaded by the category rows) and the grid is capped at {@link ICON_GRID_LIMIT} cells, so
 * a blank search never mounts ~2,000 icons.
 */
export function IconPickerPanel({ value, categoryName, locale, onSelect }: IconPickerPanelProps) {
    const t = useTranslations("Categories.inspector.icon");
    const [query, setQuery] = useState("");
    const results = useMemo(() => searchIcons(LUCIDE_ICON_NAMES, query), [query]);
    const suggestions = useMemo(() => suggestedIcons(LUCIDE_ICON_NAMES, categoryName, value), [categoryName, value]);
    const searching = query.trim() !== "";
    const shown = results.slice(0, ICON_GRID_LIMIT);
    const count =
        results.length > shown.length
            ? t("showingOf", { shown: formatNumber(shown.length, locale), total: formatNumber(results.length, locale) })
            : formatNumber(results.length, locale);

    /**
     * Focus the search as soon as the lazily loaded panel mounts — the popover has already moved
     * focus into its popup by then, so this only moves it from the popup to the field.
     */
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    const groups = useMemo<IconGroup[]>(() => {
        const out: IconGroup[] = [];
        if (!searching && suggestions.length > 0) out.push({ value: "suggested", items: suggestions });
        out.push({ value: "all", items: searching ? shown : [NONE, ...shown] });
        return out.filter((group) => group.items.length > 0);
    }, [searching, suggestions, shown]);

    const pick = (item: string) => onSelect(item === NONE ? null : item);

    return (
        <Autocomplete.Root
            open
            inline
            grid
            items={groups}
            filter={null}
            value={query}
            onValueChange={(next) => setQuery(next)}
            autoHighlight
        >
            <div className="flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-3">
                <div className="relative">
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Autocomplete.Input
                        ref={inputRef}
                        placeholder={t("searchPlaceholder")}
                        aria-label={t("searchPlaceholder")}
                        autoComplete="off"
                        spellCheck={false}
                        dir={query.length > 0 ? "auto" : undefined}
                        className="h-9 w-full rounded-md border border-input bg-transparent ps-8 pe-3 text-ui outline-none placeholder:text-start placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    />
                </div>

                <ScrollArea viewportClassName="max-h-72 overscroll-contain [scroll-padding-block:0.25rem]">
                    <Autocomplete.Empty>
                        <p className="py-6 text-center text-muted-foreground text-ui">{t("noMatches")}</p>
                    </Autocomplete.Empty>
                    <Autocomplete.List aria-label={t("label")} className="flex flex-col gap-3 pe-2.5">
                        {(group: IconGroup) => (
                            <Autocomplete.Group key={group.value} items={group.items} className="flex flex-col gap-1.5">
                                <Autocomplete.GroupLabel className="flex items-baseline justify-between gap-2 font-medium text-muted-foreground text-meta">
                                    <span>
                                        {group.value === "suggested" ? t("suggested") : searching ? t("results") : t("all")}
                                    </span>
                                    {group.value === "all" ? <span className="font-normal tabular-nums">{count}</span> : null}
                                </Autocomplete.GroupLabel>
                                <div role="presentation" className="flex flex-col gap-1">
                                    {chunk(group.items, COLUMNS).map((row, index) => (
                                        <Autocomplete.Row key={index} className="grid grid-cols-8 gap-1">
                                            {row.map((item) => (
                                                <IconCell
                                                    key={item}
                                                    item={item}
                                                    label={item === NONE ? t("none") : item}
                                                    selected={item === NONE ? value === null : item === value}
                                                    onPick={pick}
                                                />
                                            ))}
                                        </Autocomplete.Row>
                                    ))}
                                </div>
                            </Autocomplete.Group>
                        )}
                    </Autocomplete.List>
                </ScrollArea>
                {results.length > shown.length ? <p className="text-muted-foreground text-meta">{t("refineHint")}</p> : null}
            </div>
        </Autocomplete.Root>
    );
}

function chunk<T>(items: readonly T[], size: number): T[][] {
    const rows: T[][] = [];
    for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
    return rows;
}

function IconCell({
    item,
    label,
    selected,
    onPick,
}: {
    item: string;
    label: string;
    selected: boolean;
    onPick: (item: string) => void;
}) {
    return (
        <Autocomplete.Item
            value={item}
            onClick={() => onPick(item)}
            aria-label={label}
            aria-selected={selected}
            title={label}
            className={cn(
                "grid size-9 cursor-default select-none place-items-center rounded-md text-foreground outline-none",
                "data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                selected && "bg-primary/10 text-link ring-1 ring-primary/40",
            )}
        >
            {item === NONE ? (
                <CircleSlash aria-hidden="true" className="size-4 text-muted-foreground" />
            ) : (
                <CatalogueIcon
                    name={item}
                    aria-hidden="true"
                    className="size-4"
                    fallback={<span aria-hidden="true" className="size-4" />}
                />
            )}
        </Autocomplete.Item>
    );
}
