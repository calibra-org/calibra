"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { IconGlyph } from "#/components/icon-picker/icon-glyph";
import { useEditingLocale } from "#/components/localized";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { DataGridCellCount, DataGridCellImage } from "#/components/ui/data-grid/cells";
import {
    type SortableTreeApi,
    SortableTreeItem,
    type SortableTreeRowState,
    stopTreePointer,
} from "#/components/ui/sortable-tree";
import { FolderTree, Pencil, Plus, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminCategory } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SlugChip } from "../_taxonomy-shared/slug-chip";

import type { CategoryTreeRow } from "./types";

interface CategoryTreeRowViewProps {
    row: CategoryTreeRow;
    state: SortableTreeRowState;
    locale: Locale;
    /** Own + descendants' product counts, shown on a parent row. */
    subtreeProductCount: number;
    isSelected: boolean;
    /** This row is currently checked for bulk-action selection. Independent of `isSelected`. */
    isChecked: boolean;
    onMove: SortableTreeApi<AdminCategory>["moveByKeyboard"];
    onSelect: (id: number) => void;
    onToggleExpand: (id: number) => void;
    onAddChild: (parentId: number) => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
    onToggleChecked: (id: number) => void;
}

/**
 * One row in the category tree. The whole row is the drag activator (with an 8px distance
 * constraint so clicks still navigate) — the grip handle is purely a visual cue and stays
 * visible at low opacity so the affordance is discoverable without hovering. The chevron and
 * action buttons stop pointer propagation so their tap targets stay clickable.
 *
 * Visual feedback during drag:
 *
 *   - Active row: dimmed + scaled, its indent animates toward the projected depth.
 *   - Drop-parent row: primary-tinted halo + ring so the user knows where the row will land.
 *   - Other rows: dnd-kit's transition shifts them out of the way automatically.
 */
export function CategoryTreeRowView({
    row,
    state,
    locale,
    subtreeProductCount,
    isSelected,
    isChecked,
    onSelect,
    onToggleExpand,
    onMove,
    onAddChild,
    onEdit,
    onDelete,
    onToggleChecked,
}: CategoryTreeRowViewProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Categories");
    const { isActive } = state;
    /**
     * Parent rows show the rolled-up count (own + descendants) so a parent whose products all
     * live in its leaves no longer reads "0"; the tooltip spells out direct vs. rolled-up.
     */
    const directProductCount = row.item.productCount;
    const shownProductCount = row.hasChildren ? subtreeProductCount : directProductCount;
    const productCountTitle = row.hasChildren
        ? t("productCount.rolledUp", {
              direct: formatNumber(directProductCount, locale),
              total: formatNumber(shownProductCount, locale),
          })
        : t("productCount.direct", { direct: formatNumber(directProductCount, locale) });

    return (
        <SortableTreeItem
            row={row}
            state={state}
            isSelected={isSelected}
            isChecked={isChecked}
            onSelect={onSelect}
            onToggleExpand={onToggleExpand}
            onMove={onMove}
            leading={
                <Checkbox
                    aria-label={t("selectRow", { name: row.item.name[mainLocale] || t("untitled") })}
                    checked={isChecked}
                    onCheckedChange={() => onToggleChecked(row.item.id)}
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={stopTreePointer}
                    className="ms-0.5 shrink-0"
                />
            }
        >
            <CategoryThumb url={row.item.imageUrl} icon={row.item.icon ?? null} alt={row.item.name[mainLocale] ?? ""} />

            <div className="flex min-w-0 flex-1 items-center gap-2">
                {/** With a cover image in the thumb, the picked icon still shows beside the name. */}
                {row.item.icon && row.item.imageUrl ? (
                    <span title={row.item.icon} className="grid size-5 shrink-0 place-items-center text-muted-foreground">
                        <IconGlyph name={row.item.icon} className="size-3.5" />
                    </span>
                ) : null}
                {/** Top-level categories carry the weight; their children read at 400 under them. */}
                <span className={cn("truncate text-foreground text-ui", row.depth === 0 && "font-medium")}>
                    {row.item.name[mainLocale] || t("untitled")}
                </span>
                <SlugChip value={row.item.slug[mainLocale] ?? ""} className="hidden min-w-0 sm:inline-block" />
                {/**
                 * The inline "↳ parent" badge previously lived here; it doubled the
                 * caption already attached to the DragOverlay ghost and cluttered the
                 * dimmed active row. The ghost carries the parent name now.
                 */}
            </div>

            {/**
             * On phones the subtree badge and inline actions would leave the name no width at
             * all; tapping the row opens the inspector, which carries the same actions.
             */}
            <div className="flex shrink-0 items-center gap-3">
                {row.hasChildren && (
                    <span
                        title={t("descendantCount", { count: formatNumber(row.descendantCount, locale) })}
                        aria-label={t("descendantCount", { count: formatNumber(row.descendantCount, locale) })}
                        className="inline-flex items-center gap-1 text-meta text-muted-foreground max-sm:hidden"
                    >
                        <FolderTree className="size-3" aria-hidden="true" />
                        <span className="tabular-nums">{formatNumber(row.descendantCount, locale)}</span>
                    </span>
                )}
                {/** Counts are plain numbers, not pills (CELLS.md kind 7): 500 when the category holds products, a muted «۰» when empty. */}
                <span title={productCountTitle} aria-label={productCountTitle} className="min-w-6 text-end">
                    <DataGridCellCount value={shownProductCount} locale={locale} />
                </span>

                <div
                    className={cn(
                        "flex items-center gap-0.5 opacity-0 transition-opacity max-sm:hidden",
                        "group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
                        isActive && "opacity-0",
                    )}
                >
                    <IconButton
                        type="button"
                        size="xs"
                        className="pointer-coarse:size-8"
                        aria-label={t("editAria", { name: row.item.name[mainLocale] || t("untitled") })}
                        onPointerDown={stopTreePointer}
                        onClick={(event) => {
                            event.stopPropagation();
                            onEdit(row.item.id);
                        }}
                    >
                        <Pencil className="size-3.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        type="button"
                        size="xs"
                        className="pointer-coarse:size-8"
                        aria-label={t("addChildAria", { name: row.item.name[mainLocale] || t("untitled") })}
                        onPointerDown={stopTreePointer}
                        onClick={(event) => {
                            event.stopPropagation();
                            onAddChild(row.item.id);
                        }}
                    >
                        <Plus className="size-3.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        type="button"
                        size="xs"
                        className="pointer-coarse:size-8"
                        tone="danger"
                        aria-label={t("deleteAria", { name: row.item.name[mainLocale] || t("untitled") })}
                        onPointerDown={stopTreePointer}
                        onClick={(event) => {
                            event.stopPropagation();
                            onDelete(row.item.id);
                        }}
                    >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                    </IconButton>
                </div>
            </div>
        </SortableTreeItem>
    );
}

interface CategoryThumbProps {
    url: string | null;
    /** The picked lucide icon — shown when there is no image, as on the storefront. */
    icon: string | null;
    alt: string;
}

/** The 28px table tile (CELLS.md kind 3): inset surface, subtle ring; the picked icon, the image or a faint glyph. */
const THUMB_TILE =
    "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-inset ring-1 ring-border-subtle";

function CategoryThumb({ url, icon, alt }: CategoryThumbProps) {
    if ((url === null || url.length === 0) && icon !== null) {
        return (
            <div className={cn(THUMB_TILE, "text-muted-foreground")} title={icon} aria-hidden="true">
                <IconGlyph name={icon} className="size-3.5" />
            </div>
        );
    }
    return <DataGridCellImage src={url} alt={alt} size={7} />;
}
