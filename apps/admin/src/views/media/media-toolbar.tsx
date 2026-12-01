"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Calendar, CheckSquare, Filter, LayoutGrid, List, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { cn } from "#/lib/utils";

import { formatMonthLabel, type MediaTypeFilter, type MediaViewMode } from "./types";

interface MediaToolbarProps {
    search: string;
    onSearchChange: (value: string) => void;
    type: MediaTypeFilter;
    onTypeChange: (value: MediaTypeFilter) => void;
    month: string;
    onMonthChange: (value: string) => void;
    months: readonly string[];
    view: MediaViewMode;
    onViewChange: (value: MediaViewMode) => void;
    bulkMode: boolean;
    onBulkModeChange: (value: boolean) => void;
    locale: Locale;
}

const TYPE_OPTIONS: MediaTypeFilter[] = [
    "all",
    "image",
    "audio",
    "video",
    "document",
    "spreadsheet",
    "archive",
    "unattached",
    "mine",
];

/**
 * Two-row toolbar. The action cluster (Add media · Bulk select · View toggle) sits at the start
 * of the first row so the operator can find primary actions without scanning past filters; the
 * filter row underneath holds search + the two dropdowns. Only the primary CTA (Add media) is
 * filled — the bulk toggle and view toggle use subtle outline / segmented styling so a screen
 * full of buttons doesn't read as a wall of blue.
 */
export function MediaToolbar({
    search,
    onSearchChange,
    type,
    onTypeChange,
    month,
    onMonthChange,
    months,
    view,
    onViewChange,
    bulkMode,
    onBulkModeChange,
    locale,
}: MediaToolbarProps) {
    const t = useTranslations("Media");
    const tToolbar = useTranslations("Media.toolbar");
    const tTypes = useTranslations("Media.mediaTypes");
    const tDate = useTranslations("Media.dateFilter");
    const tMonth = useTranslations("Media.monthNames");
    const tViewToggle = useTranslations("Media.viewToggle");

    /** One toolbar row, every control 28px (spec §6.2): search and filters at the start, bulk mode and view at the end. */
    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-60">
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

            {/** Two equal columns under the full-width search on phones; inline beside it from `sm`. */}
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                <Select value={type} onValueChange={(value) => onTypeChange(value as MediaTypeFilter)}>
                    <SelectTrigger className="h-7 w-full gap-2 sm:w-44" aria-label={tTypes("all")}>
                        <Filter className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <SelectValue className="flex-1 truncate text-start">
                            {(value) => {
                                const key = typeof value === "string" && value.length > 0 ? value : "all";
                                return tTypes(key as Parameters<typeof tTypes>[0]);
                            }}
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

                <Select
                    value={month === "" ? "all" : month}
                    onValueChange={(value) => {
                        const next = typeof value === "string" ? value : "";
                        onMonthChange(next === "all" ? "" : next);
                    }}
                >
                    <SelectTrigger className="h-7 w-full gap-2 sm:w-44" aria-label={tDate("all")}>
                        <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <SelectValue className="flex-1 truncate text-start">
                            {(value) => {
                                if (typeof value !== "string" || value.length === 0 || value === "all") return tDate("all");
                                return formatMonthLabel(value, locale, (key) => tMonth(key as Parameters<typeof tMonth>[0]));
                            }}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">{tDate("all")}</SelectItem>
                        {months.map((bucket) => (
                            <SelectItem key={bucket} value={bucket}>
                                {formatMonthLabel(bucket, locale, (key) => tMonth(key as Parameters<typeof tMonth>[0]))}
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
                >
                    {bulkMode ? <X aria-hidden="true" /> : <CheckSquare aria-hidden="true" />}
                    {bulkMode ? t("bulkToggleExit") : t("bulkToggle")}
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
