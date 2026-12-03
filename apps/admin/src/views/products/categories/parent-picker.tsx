"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { buildTaxonomyIndex, pathLabel, type TaxonomyId } from "#/components/business/taxonomy-field/taxonomy-model";
import { TaxonomyPicker } from "#/components/business/taxonomy-field/taxonomy-picker";
import type { TaxonomySource } from "#/components/business/taxonomy-field/taxonomy-sources";
import { useEditingLocale } from "#/components/localized";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { FolderTree } from "#/icons";
import { cn } from "#/lib/utils";

import type { AdminCategoryLike } from "./category-inspector";

interface ParentPickerProps {
    rows: AdminCategoryLike[];
    /** Category being edited — excluded from the picker along with its descendants. */
    excludeId: number | null;
    /** Set of descendant ids of `excludeId`. Pre-computed by the inspector. */
    excludeDescendants: ReadonlySet<number>;
    value: number | null;
    onChange: (value: number | null) => void;
    disabled?: boolean;
}

/**
 * The inspector's parent category: the shared {@link TaxonomyPicker} in single mode over the
 * workbench's own rows (so an unsaved rename shows at once), «بدون والد» first, the category and
 * its subtree left out, Persian-aware search through the parents. The trigger names the parent with
 * its path.
 */
export function ParentPicker({ rows, excludeId, excludeDescendants, value, onChange, disabled }: ParentPickerProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Categories.inspector.parent");

    const source = useMemo<TaxonomySource>(
        () => ({
            kind: "category",
            nodes: rows.map((row) => ({
                id: row.id,
                name: row.name[mainLocale] || t("untitled"),
                parentId: row.parentId,
                count: row.productCount ?? 0,
            })),
            isPending: false,
        }),
        [rows, mainLocale, t],
    );
    const excludeIds = useMemo<ReadonlySet<TaxonomyId>>(
        () => new Set<TaxonomyId>([...(excludeId === null ? [] : [excludeId]), ...excludeDescendants]),
        [excludeId, excludeDescendants],
    );
    const selectedPath = useMemo(
        () => (value === null ? "" : pathLabel(buildTaxonomyIndex(source.nodes), value)),
        [source.nodes, value],
    );

    return (
        <TaxonomyPicker
            source={source}
            mode="single"
            selected={value === null ? [] : [value]}
            onPick={(next) => onChange(next === null ? null : Number(next))}
            nullOption={t("none")}
            excludeIds={excludeIds}
            searchPlaceholder={t("searchPlaceholder")}
            disabled={disabled}
            renderTrigger={(props) => (
                <button
                    type="button"
                    {...props}
                    className={cn(
                        "inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-field px-2.5 text-ui outline-none transition-[color,box-shadow,border-color]",
                        "hover:border-input-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
                        "disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                >
                    <span className="flex min-w-0 items-center gap-2">
                        <FolderTree className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className={cn("truncate text-start", value === null && "text-muted-foreground")}>
                            {value === null || selectedPath === "" ? t("none") : selectedPath}
                        </span>
                    </span>
                    <MenuTriggerChevron />
                </button>
            )}
        />
    );
}
