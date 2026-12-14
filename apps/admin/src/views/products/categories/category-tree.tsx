"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { useEditingLocale } from "#/components/localized";
import { Badge } from "#/components/ui/badge";
import { SortableTree, type SortableTreeApi } from "#/components/ui/sortable-tree";
import type { AdminCategory } from "#/lib/types";

import { CategoryTreeRowView } from "./category-tree-row";
import type { CategoryTreeRow } from "./types";

interface CategoryTreeProps {
    /** The tree's drag state, with the rows to show (the whole tree, or a search's matches). */
    tree: Pick<
        SortableTreeApi<AdminCategory>,
        | "activeId"
        | "activeRow"
        | "projection"
        | "activeProjectedDepth"
        | "onDragStart"
        | "onDragMove"
        | "onDragEnd"
        | "onDragCancel"
        | "moveByKeyboard"
    > & { flatRowsForDrag: CategoryTreeRow[] };
    /** Rolled-up product counts per category (own + descendants). */
    subtreeProducts: ReadonlyMap<number, number>;
    selectedId: number | null;
    checkedIds: Set<number>;
    locale: Locale;
    onSelect: (id: number) => void;
    onToggleExpand: (id: number) => void;
    onAddChild: (parentId: number) => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
    onToggleChecked: (id: number) => void;
}

/** The product category tree: the shared `SortableTree` with the product rows (thumbnail, counts, actions). */
export function CategoryTree({ tree, subtreeProducts, selectedId, checkedIds, locale, ...handlers }: CategoryTreeProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Categories");
    const nameOf = (category: AdminCategory) => category.name[mainLocale] || t("untitled");

    return (
        <SortableTree<AdminCategory>
            tree={tree}
            label={t("tree.label")}
            nameOf={nameOf}
            ghostTrailing={(category) => (
                <Badge variant="secondary" className="tabular-nums">
                    {category.productCount}
                </Badge>
            )}
            renderRow={(row, state) => (
                <CategoryTreeRowView
                    key={row.item.id}
                    row={row}
                    state={state}
                    locale={locale}
                    subtreeProductCount={subtreeProducts.get(row.item.id) ?? row.item.productCount}
                    isSelected={selectedId === row.item.id}
                    isChecked={checkedIds.has(row.item.id)}
                    onMove={tree.moveByKeyboard}
                    {...handlers}
                />
            )}
        />
    );
}
