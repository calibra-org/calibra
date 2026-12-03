"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { IconButton } from "#/components/ui/button";
import { SearchField } from "#/components/ui/search-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { ArrowUpDown, Filter, FolderTree, PanelLeft } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import {
    buildFolderTree,
    MEDIA_GROUPS,
    MEDIA_SORTS,
    type MediaDateSelection,
    type MediaOverview,
    type MediaScope,
    type MediaSort,
    scopeFromSearch,
    writeScope,
} from "./library-model";
import { MediaDateFilter } from "./media-date-filter";
import { MEDIA_TYPE_OPTIONS, type MediaTypeFilter } from "./types";

interface MediaToolbarProps {
    search: string;
    onSearchChange: (value: string) => void;
    type: MediaTypeFilter;
    onTypeChange: (value: MediaTypeFilter) => void;
    /** The types the select offers; one option shows it locked (a picker that takes only images). */
    typeOptions?: readonly MediaTypeFilter[];
    date: MediaDateSelection | null;
    onDateChange: (value: MediaDateSelection | null) => void;
    sort: MediaSort;
    onSortChange: (value: MediaSort) => void;
    scope: MediaScope;
    onScopeChange: (scope: MediaScope) => void;
    overview: MediaOverview | undefined;
    /** The rail toggle (md and up); left out, there is none. */
    railOpen?: boolean;
    onRailToggle?: () => void;
    /** Controls at the inline end: the library's bulk select and view switch, a picker's select all. */
    end?: ReactNode;
    locale: Locale;
}

/**
 * One toolbar row, every control 28px (design-system §6.2): the rail toggle, search, the scope
 * select (phones, where the rail is hidden), type, date and sort at the start; the host's own
 * controls (`end`) at the end. Shared by `/media` and the media picker. It sits above the scrolling
 * grid, so it stays in view while the grid scrolls.
 */
export function MediaToolbar({
    search,
    onSearchChange,
    type,
    onTypeChange,
    typeOptions = MEDIA_TYPE_OPTIONS,
    date,
    onDateChange,
    sort,
    onSortChange,
    scope,
    onScopeChange,
    overview,
    railOpen,
    onRailToggle,
    end,
    locale,
}: MediaToolbarProps) {
    const tToolbar = useTranslations("Media.toolbar");
    const tTypes = useTranslations("Media.mediaTypes");
    const tLibrary = useTranslations("Media.library");

    return (
        <div className="flex flex-wrap items-center gap-2">
            {onRailToggle === undefined ? null : (
                <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="hidden md:inline-flex"
                    aria-label={railOpen ? tLibrary("hideRail") : tLibrary("showRail")}
                    aria-pressed={railOpen}
                    onClick={onRailToggle}
                >
                    <PanelLeft className="rtl:-scale-x-100" aria-hidden="true" />
                </IconButton>
            )}

            {/** The shared search box; the view debounces the query itself, so this commits every keystroke. */}
            <SearchField
                value={search}
                onValueChange={onSearchChange}
                placeholder={tToolbar("searchPlaceholder")}
                clearLabel={tToolbar("clearSearch")}
                debounceMs={0}
            />

            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
                <MediaScopeSelect
                    scope={scope}
                    onScopeChange={onScopeChange}
                    overview={overview}
                    locale={locale}
                    className="col-span-2 md:hidden"
                />

                <Select
                    value={type}
                    onValueChange={(value) => onTypeChange(value as MediaTypeFilter)}
                    disabled={typeOptions.length < 2}
                >
                    <SelectTrigger className="h-7 w-full gap-2 sm:w-36" aria-label={tTypes("all")}>
                        <Filter className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <SelectValue className="flex-1 truncate text-start">
                            {(value) =>
                                tTypes(
                                    (typeof value === "string" && value.length > 0 ? value : "all") as Parameters<
                                        typeof tTypes
                                    >[0],
                                )
                            }
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {typeOptions.map((option) => (
                            <SelectItem key={option} value={option}>
                                {tTypes(option as Parameters<typeof tTypes>[0])}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <MediaDateFilter value={date} onChange={onDateChange} className="w-full sm:w-40" />

                <Select value={sort} onValueChange={(value) => onSortChange(value as MediaSort)}>
                    <SelectTrigger className="col-span-2 h-7 w-full gap-2 sm:w-32" aria-label={tLibrary("sort.label")}>
                        <ArrowUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <SelectValue className="flex-1 truncate text-start">
                            {(value) => tLibrary(`sort.${(typeof value === "string" ? value : "newest") as MediaSort}`)}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {MEDIA_SORTS.map((option) => (
                            <SelectItem key={option} value={option}>
                                {tLibrary(`sort.${option}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            {end === undefined ? null : <div className="ms-auto flex items-center gap-2">{end}</div>}
        </div>
    );
}

interface MediaScopeSelectProps {
    scope: MediaScope;
    onScopeChange: (scope: MediaScope) => void;
    overview: MediaOverview | undefined;
    locale: Locale;
    className?: string;
}

/** The rail as one select, for phones: all, unfiled, every folder (subfolders indented), then the smart groups. */
export function MediaScopeSelect({ scope, onScopeChange, overview, locale, className }: MediaScopeSelectProps) {
    const t = useTranslations("Media.library");
    const encode = (value: MediaScope) => writeScope(new URLSearchParams(), value).toString() || "all";
    const decode = (raw: string) => scopeFromSearch(new URLSearchParams(raw === "all" ? "" : raw));
    const count = (value: number | undefined) => (value === undefined ? "" : ` (${formatNumber(value, locale)})`);
    const options: Array<{ value: string; label: string; indent?: boolean }> = [
        { value: "all", label: `${t("all")}${count(overview?.total)}` },
        { value: encode({ kind: "unfiled" }), label: `${t("unfiled")}${count(overview?.unfiled)}` },
    ];
    for (const node of buildFolderTree(overview?.folders ?? [])) {
        options.push({
            value: encode({ kind: "folder", id: node.folder.id }),
            label: `${node.folder.name}${count(node.folder.mediaCount)}`,
        });
        for (const child of node.children) {
            options.push({
                value: encode({ kind: "folder", id: child.id }),
                label: `${child.name}${count(child.mediaCount)}`,
                indent: true,
            });
        }
    }
    for (const group of MEDIA_GROUPS) {
        options.push({
            value: encode({ kind: "group", group }),
            label: `${t(`group.${group}`)}${count(overview?.groups[group])}`,
        });
    }
    const current = encode(scope);
    return (
        <Select value={current} onValueChange={(value) => onScopeChange(decode(String(value)))}>
            <SelectTrigger className={cn("h-7 w-full gap-2", className)} aria-label={t("railLabel")}>
                <FolderTree className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <SelectValue className="flex-1 truncate text-start">
                    {(value) => options.find((option) => option.value === value)?.label ?? t("all")}
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value} className={cn(option.indent === true && "ps-6")}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
