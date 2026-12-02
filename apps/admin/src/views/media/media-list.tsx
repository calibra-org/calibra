"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
    DataGridCellAvatar,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellImage,
    ROW_REVEAL_CLASS,
    SECONDARY_LINE_CLASS,
} from "#/components/ui/data-grid/cells";
import { HEAD_ROW_CLASS } from "#/components/ui/data-grid/sticky-columns";
import { EmptyState } from "#/components/ui/empty-state";
import {
    Download,
    Eye,
    File,
    FileArchive,
    FileAudio,
    FileSpreadsheet,
    FileText,
    FileVideo,
    ImageIcon,
    Link2 as LinkIcon,
    Pencil,
    Search,
    Trash2,
} from "#/icons";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { mediaVariantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { classifyMediaType, formatFileSize, type MediaCategory } from "./types";

interface MediaListProps {
    rows: readonly AdminMedia[];
    selectedIds: ReadonlySet<number>;
    activeId: number | null;
    bulkMode: boolean;
    locale: Locale;
    isLoading: boolean;
    isFiltering: boolean;
    canLoadMore: boolean;
    isLoadingMore: boolean;
    onRowOpen: (row: AdminMedia) => void;
    onRowToggle: (id: number) => void;
    onToggleAll: () => void;
    onEdit: (row: AdminMedia) => void;
    onDelete: (row: AdminMedia) => void;
    onView: (row: AdminMedia) => void;
    onCopyUrl: (row: AdminMedia) => void;
    onDownload: (row: AdminMedia) => void;
    onLoadMore: () => void;
}

/**
 * List view. Hand-rolled `<table>` mirroring the brands / tags list: a leading checkbox column when
 * bulk mode is on, the file entity (32px tile, title over dimensions · size · file name) in 56px
 * two-line rows, and the Edit / View / Copy URL / Download / Delete icons in a trailing actions
 * column revealed on row hover or focus (always shown on touch), like every other admin table.
 */
export function MediaList({
    rows,
    selectedIds,
    activeId,
    bulkMode,
    locale,
    isLoading,
    isFiltering,
    canLoadMore,
    isLoadingMore,
    onRowOpen,
    onRowToggle,
    onToggleAll,
    onEdit,
    onDelete,
    onView,
    onCopyUrl,
    onDownload,
    onLoadMore,
}: MediaListProps) {
    const t = useTranslations("Media");
    const tTable = useTranslations("Media.table");
    const tRow = useTranslations("Media.row");
    const tEmpty = useTranslations("Media.emptyList");

    if (rows.length === 0 && !isLoading) {
        const key = isFiltering ? "noResults" : "empty";
        return (
            <EmptyState
                icon={Search}
                title={tEmpty(`${key}.title` as Parameters<typeof tEmpty>[0])}
                description={tEmpty(`${key}.description` as Parameters<typeof tEmpty>[0])}
                className="min-h-60"
            />
        );
    }

    const allVisibleSelected = rows.length > 0 && rows.every((row) => selectedIds.has(row.id));
    const stopAndCall = (handler: (row: AdminMedia) => void, row: AdminMedia) => (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        handler(row);
    };

    return (
        <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-lg border border-border">
                <table className="w-full text-ui">
                    <thead>
                        <tr className={HEAD_ROW_CLASS}>
                            {bulkMode && (
                                <th className="w-10 ps-4 pe-2">
                                    <Checkbox
                                        aria-label={tTable("selectAll")}
                                        checked={allVisibleSelected}
                                        onCheckedChange={onToggleAll}
                                    />
                                </th>
                            )}
                            <th className="w-1/2 px-3 text-start font-medium">{tTable("file")}</th>
                            <th className="hidden px-3 text-start font-medium md:table-cell">{tTable("author")}</th>
                            <th className="hidden px-3 text-start font-medium lg:table-cell">{tTable("uploadedIn")}</th>
                            <th className="px-3 text-start font-medium">{tTable("date")}</th>
                            <th className="w-px whitespace-nowrap pe-4">
                                <span className="sr-only">{tTable("actions")}</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => {
                            const isSelected = selectedIds.has(row.id);
                            const isActive = activeId === row.id;
                            const display = row.title ?? row.filename;
                            return (
                                <tr
                                    key={row.id}
                                    className={cn(
                                        "group/row h-14 border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:duration-0",
                                        isActive || isSelected ? "bg-selected" : "hover:bg-accent",
                                    )}
                                >
                                    {bulkMode && (
                                        <td className="w-10 ps-4 pe-2 align-middle">
                                            <Checkbox
                                                aria-label={tTable("selectRow", { name: display })}
                                                checked={isSelected}
                                                onCheckedChange={() => onRowToggle(row.id)}
                                            />
                                        </td>
                                    )}
                                    <td className="max-w-0 px-3 align-middle">
                                        <FileCell row={row} display={display} locale={locale} onOpen={() => onRowOpen(row)} />
                                    </td>
                                    <td className="hidden px-3 align-middle md:table-cell">
                                        {row.uploadedByUserId === null ? (
                                            <DataGridCellEmpty />
                                        ) : (
                                            <span className="flex min-w-0 items-center gap-2 text-foreground">
                                                <DataGridCellAvatar name={null} size={6} />
                                                <span className="truncate tabular-nums">
                                                    #{formatOrderNumber(row.uploadedByUserId, locale)}
                                                </span>
                                            </span>
                                        )}
                                    </td>
                                    {/** Attachments aren't tracked yet, so the column is blank (empty is its norm), not a column of dashes. */}
                                    <td className="hidden px-3 align-middle lg:table-cell">
                                        <span className="sr-only">{tTable("unknown")}</span>
                                    </td>
                                    <td className="px-3 align-middle">
                                        <DataGridCellDate value={row.createdAt} locale={locale} />
                                    </td>
                                    <td className="w-px whitespace-nowrap ps-2 pe-4 text-end align-middle">
                                        {/** Row actions stay out of the way until the row is hovered or focused (spec §4.6); touch shows them. */}
                                        <div
                                            className={cn(
                                                "inline-flex items-center gap-0.5 transition-opacity duration-150",
                                                ROW_REVEAL_CLASS,
                                                isActive && "opacity-100",
                                            )}
                                        >
                                            <RowAction icon={Pencil} label={tRow("edit")} onClick={stopAndCall(onEdit, row)} />
                                            <RowAction icon={Eye} label={tRow("view")} onClick={stopAndCall(onView, row)} />
                                            <RowAction
                                                icon={LinkIcon}
                                                label={tRow("copyUrl")}
                                                onClick={stopAndCall(onCopyUrl, row)}
                                            />
                                            <RowAction
                                                icon={Download}
                                                label={tRow("download")}
                                                onClick={stopAndCall(onDownload, row)}
                                            />
                                            <RowAction
                                                icon={Trash2}
                                                label={tRow("delete")}
                                                tone="danger"
                                                onClick={stopAndCall(onDelete, row)}
                                            />
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {canLoadMore && (
                <div className="flex justify-center">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onLoadMore}
                        disabled={isLoadingMore}
                        className="h-9 px-6"
                    >
                        {isLoadingMore ? t("loadMoreLoading") : t("loadMore")}
                    </Button>
                </div>
            )}
        </div>
    );
}

interface FileCellProps {
    row: AdminMedia;
    display: string;
    locale: Locale;
    onOpen: () => void;
}

/**
 * The file entity (CELLS.md kind 3): a 32px cover tile (the kind's glyph for non-images), the title at
 * 500 (the row's anchor, opens the details) over the muted facts: dimensions · size · file name.
 */
function FileCell({ row, display, locale, onOpen }: FileCellProps) {
    const category = classifyMediaType(row.mime);
    const src = category === "image" ? mediaVariantUrl(row, "thumbnail") : null;
    const facts = [
        row.width !== null && row.height !== null
            ? `\u2066${formatNumber(row.width, locale)}×${formatNumber(row.height, locale)}\u2069`
            : null,
        row.sizeBytes !== null && row.sizeBytes > 0 ? `\u2066${formatFileSize(row.sizeBytes, locale)}\u2069` : null,
        row.title === null || row.title === row.filename ? null : `\u2068${row.filename}\u2069`,
    ].filter((fact): fact is string => fact !== null);
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <DataGridCellImage src={src} alt={row.alt ?? ""} size={8} fit="cover" icon={pickIcon(category)} />
            <span className="flex min-w-0 flex-col">
                <button
                    type="button"
                    onClick={onOpen}
                    title={display}
                    className="block max-w-full truncate rounded-sm text-start font-medium text-foreground outline-none underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
                >
                    <bdi>{display}</bdi>
                </button>
                {facts.length > 0 ? (
                    <span className={cn(SECONDARY_LINE_CLASS, "tabular-nums")} title={facts.join(" · ")}>
                        {facts.join(" · ")}
                    </span>
                ) : null}
            </span>
        </span>
    );
}

interface RowActionProps {
    icon: typeof Pencil;
    label: string;
    onClick: (event: MouseEvent<HTMLButtonElement>) => void;
    tone?: "default" | "danger";
}

function RowAction({ icon: Icon, label, onClick, tone = "default" }: RowActionProps) {
    return (
        <IconButton type="button" size="xs" aria-label={label} tone={tone === "danger" ? "danger" : undefined} onClick={onClick}>
            <Icon aria-hidden="true" />
        </IconButton>
    );
}

function pickIcon(category: MediaCategory) {
    if (category === "image") return ImageIcon;
    if (category === "audio") return FileAudio;
    if (category === "video") return FileVideo;
    if (category === "spreadsheet") return FileSpreadsheet;
    if (category === "archive") return FileArchive;
    if (category === "document") return FileText;
    return File;
}
