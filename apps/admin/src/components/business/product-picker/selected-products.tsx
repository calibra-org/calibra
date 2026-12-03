"use client";

import { useLazyModule } from "@raayti/panel-kit/lazy-module";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Button, IconButton } from "#/components/ui/button";
import { X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type PickerRowState, useProductPickerRows } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import { ProductRowBody, ProductThumb, ROW_HEIGHT_CLASS, SkeletonRowBody } from "./product-row";
import type { SortableRowsProps } from "./sortable-rows";

interface SelectedProductsProps {
    ids: readonly number[];
    onChange: (next: number[]) => void;
    /** Drag-and-drop order (upsells, grouped members, a collection's items). */
    sortable: boolean;
    disabled?: boolean;
    /** Names the list for screen readers («بیش‌فروش‌ها»). */
    label?: string;
}

const ROW_CLASS = cn("flex items-center gap-3 bg-card px-2", ROW_HEIGHT_CLASS);
const LIST_CLASS = "flex flex-col divide-y divide-border-subtle overflow-hidden rounded-md border border-border";

const loadSortableRows = () => import("./sortable-rows").then((module) => module.SortableRows);

/**
 * The drag-and-drop rows, loaded only where a list is sortable. Until the module arrives the same
 * rows render with a gap the grip's size where the grip will be, so nothing moves when it lands.
 */
function LazySortableRows(props: SortableRowsProps) {
    const SortableRows = useLazyModule(loadSortableRows);
    // oxlint-disable-next-line react/static-components -- not created here: the loaded module's export, the same reference on every render
    if (SortableRows !== undefined) return <SortableRows {...props} />;
    return (
        <ul aria-label={props.label} className={props.listClass}>
            {props.rows.map((row) => (
                <li key={row.id} className={cn(props.rowClass, "ps-1")}>
                    <span aria-hidden="true" className="size-7 shrink-0" />
                    {props.renderRow(row)}
                </li>
            ))}
        </ul>
    );
}

/**
 * The chosen products under the picker: one row each (thumbnail, full name on up to two lines,
 * SKU and facts, price and stock, remove), in a hairline list; drag-and-drop when order matters.
 * Rows that are still loading are skeletons of the same height and a deleted product keeps its row
 * with a note, so the list never changes height when its data arrives.
 */
export function SelectedProducts({ ids, onChange, sortable, disabled = false, label }: SelectedProductsProps) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    const rows = useProductPickerRows(ids);
    if (ids.length === 0) return null;

    const remove = (id: number) => onChange(ids.filter((entry) => entry !== id));
    const nameOf = (row: PickerRowState) => (row.status === "ready" ? row.row.name : t("missing", { id: String(row.id) }));
    const content = (row: PickerRowState) => (
        <>
            <RowContent row={row} />
            {!disabled ? (
                <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("remove", { name: nameOf(row) })}
                    onClick={() => remove(row.id)}
                >
                    <X aria-hidden="true" />
                </IconButton>
            ) : null}
        </>
    );

    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex h-6 items-center justify-between gap-2 text-meta text-muted-foreground">
                <span className="tabular-nums">
                    {sortable && ids.length > 1
                        ? t("selectedOrdered", { count: ids.length, formatted: formatNumber(ids.length, locale) })
                        : t("selectedCount", { count: ids.length, formatted: formatNumber(ids.length, locale) })}
                </span>
                {!disabled && ids.length > 1 ? (
                    <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
                        {t("clearAll")}
                    </Button>
                ) : null}
            </div>
            {sortable && !disabled ? (
                <LazySortableRows
                    id={`product-picker-${label ?? "selected"}`}
                    rows={rows}
                    label={label}
                    nameOf={nameOf}
                    onReorder={onChange}
                    renderRow={content}
                    renderOverlay={(row) => (
                        <div className={cn(ROW_CLASS, "rounded-md border border-border shadow-popover")}>
                            <RowContent row={row} />
                        </div>
                    )}
                    listClass={LIST_CLASS}
                    rowClass={ROW_CLASS}
                />
            ) : (
                <ul aria-label={label} className={LIST_CLASS}>
                    {rows.map((row) => (
                        <li key={row.id} className={ROW_CLASS}>
                            {content(row)}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function RowContent({ row }: { row: PickerRowState }) {
    const t = useTranslations("ProductPicker");
    if (row.status === "loading")
        return (
            <span className="flex min-w-0 flex-1 items-center gap-3" aria-hidden="true">
                <SkeletonRowBody />
            </span>
        );
    if (row.status === "missing")
        return (
            <span className="flex min-w-0 flex-1 items-center gap-3">
                <ProductThumb src={null} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-muted-foreground text-ui">{t("missing", { id: String(row.id) })}</span>
                    <span className="text-meta text-muted-foreground">{t("missingHint")}</span>
                </span>
            </span>
        );
    return (
        <span className="flex min-w-0 flex-1 items-center gap-3">
            <ProductRowBody product={row.row} />
        </span>
    );
}
