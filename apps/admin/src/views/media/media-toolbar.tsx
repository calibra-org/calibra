"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Button, IconButton } from "#/components/ui/button";
import type { DateFilterValue } from "#/components/ui/date-picker/types";
import { Input } from "#/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { ArrowUpDown, CheckSquare, Filter, FolderTree, LayoutGrid, List, PanelLeft, Search, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import {
    buildFolderTree,
    MEDIA_GROUPS,
    MEDIA_SORTS,
    type MediaOverview,
    type MediaScope,
    type MediaSort,
    scopeFromSearch,
    writeScope,
} from "./library-model";
import { MediaDateFilter } from "./media-date-filter";
import type { MediaTypeFilter, MediaViewMode } from "./types";

interface MediaToolbarProps {
    search: string;
    onSearchChange: (value: string) => void;
    type: MediaTypeFilter;
    onTypeChange: (value: MediaTypeFilter) => void;
    date: DateFilterValue | null;
    onDateChange: (value: DateFilterValue | null) => void;
    sort: MediaSort;
    onSortChange: (value: MediaSort) => void;
    scope: MediaScope;
    onScopeChange: (scope: MediaScope) => void;
    overview: MediaOverview | undefined;
    railOpen: boolean;
    onRailToggle: () => void;
    view: MediaViewMode;
    onViewChange: (value: MediaViewMode) => void;
    bulkMode: boolean;
    onBulkModeChange: (value: boolean) => void;
    locale: Locale;
}

/** Type filter options. «استفاده‌نشده» moved to the rail's smart groups. */
const TYPE_OPTIONS: MediaTypeFilter[] = ["all", "image", "audio", "video", "document", "spreadsheet", "archive", "mine"];

/**
 * One toolbar row, every control 28px (design-system §6.2): the rail toggle, search, the scope
 * select (phones, where the rail is hidden), type, date and sort at the start; bulk select and the
 * view switch at the end. It sits above the scrolling grid, so it stays in view while the grid
 * scrolls.
 */
export function MediaToolbar({
    search,
    onSearchChange,
    type,
    onTypeChange,
    date,
    onDateChange,
    sort,
    onSortChange,
    scope,
    onScopeChange,
    overview,
    railOpen,
    onRailToggle,
    view,
    onViewChange,
    bulkMode,
    onBulkModeChange,
    locale,
}: MediaToolbarProps) {
    const t = useTranslations("Media");
    const tToolbar = useTranslations("Media.toolbar");
    const tTypes = useTranslations("Media.mediaTypes");
    const tLibrary = useTranslations("Media.library");
    const tViewToggle = useTranslations("Media.viewToggle");

    return (
        <div className="flex flex-wrap items-center gap-2">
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

            <div className="relative w-full sm:w-52">
                <Search
                    className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                />
                <Input
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    placeholder={tToolbar("searchPlaceholder")}
                    aria-label={tToolbar("searchPlaceholder")}
                    className="h-7 ps-8 pe-8"
                />
                {search.length > 0 && (
                    <IconButton
                        type="button"
                        size="xs"
                        tooltip={false}
                        aria-label={tToolbar("clearSearch")}
                        onClick={() => onSearchChange("")}
                        className="absolute end-0.5 top-1/2 -translate-y-1/2"
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                )}
            </div>

            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
                <MediaScopeSelect
                    scope={scope}
                    onScopeChange={onScopeChange}
                    overview={overview}
                    locale={locale}
                    className="col-span-2 md:hidden"
                />

                <Select value={type} onValueChange={(value) => onTypeChange(value as MediaTypeFilter)}>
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
                        {TYPE_OPTIONS.map((option) => (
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

            <div className="ms-auto flex items-center gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={cn(bulkMode && "bg-selected hover:bg-selected")}
                    onClick={() => onBulkModeChange(!bulkMode)}
                    aria-pressed={bulkMode}
                    aria-label={bulkMode ? t("bulkToggleExit") : t("bulkToggle")}
                    title={bulkMode ? t("bulkToggleExit") : t("bulkToggle")}
                >
                    {bulkMode ? <X aria-hidden="true" /> : <CheckSquare aria-hidden="true" />}
                    {/** Icon-only until there is room, so the toolbar stays one row beside the rail. */}
                    <span className="hidden 2xl:inline">{bulkMode ? t("bulkToggleExit") : t("bulkToggle")}</span>
                </Button>

                <SegmentedControl size="sm" aria-label={tViewToggle("label")} value={view} onValueChange={onViewChange}>
                    <SegmentedControlItem value="grid" aria-label={tViewToggle("grid")} className="aspect-square px-0">
                        <LayoutGrid aria-hidden="true" />
                    </SegmentedControlItem>
                    <SegmentedControlItem value="list" aria-label={tViewToggle("list")} className="aspect-square px-0">
                        <List aria-hidden="true" />
                    </SegmentedControlItem>
                </SegmentedControl>
            </div>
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
