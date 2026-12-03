"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useLayoutEffect } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { TABLE_HEAD_TRIGGER_CLASS, tableSortGlyphClass } from "#/components/ui/table";
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowUpDown,
    ChevronDown,
    ChevronsEnd,
    ChevronsStart,
    EyeOff,
    GripVertical,
    MoveHorizontal,
    PanelEnd,
    PanelStart,
    Pin,
    PinOff,
    RotateCcw,
    UnfoldHorizontal,
    X,
} from "#/icons";
import { cn } from "#/lib/utils";

import { useColumnDragHandle } from "./column-drag-handle-context";
import type { SortState } from "./types";

interface DataTableColumnHeaderProps {
    title: ReactNode;
    /** Column id used to compare against the active sort. */
    columnId: string;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHide?: () => void;
    canSort?: boolean;
    className?: string;
    /** Defaults to the grid's own `DataGrid.columns` wording. */
    labels?: { asc: string; desc: string; hide: string };
}

/**
 * Column header layout (spec §4.6):
 *
 *   [ title  glyph ]─────────────[ grip ]
 *
 * Title and glyph are one control: the column menu's trigger (sort asc / desc, clear, move, pin,
 * fit / reset width, hide), whose hit area stretches over the whole header cell
 * (`TABLE_HEAD_TRIGGER_CLASS`), so the band tints on hover and a click anywhere on the cell opens
 * the menu. The glyph is the sort arrow on a sortable column (the sorted column's arrow always
 * shows, the neutral double arrow on hover or focus) and a chevron on a column that only has a
 * menu. In an end-aligned column the row mirrors, so the label meets the figures under it. The
 * grip reads its drag attributes from the surrounding `<ColumnDragHandleProvider>`, so the same
 * component works for sortable and plain headers alike.
 */
export function DataTableColumnHeader({
    title,
    columnId,
    sort,
    onSort,
    onHide,
    canSort = true,
    className,
    labels: labelsProp,
}: DataTableColumnHeaderProps) {
    const t = useTranslations("DataGrid.columns");
    const labels = labelsProp ?? { asc: t("sortAsc"), desc: t("sortDesc"), hide: t("hide") };
    const dragHandle = useColumnDragHandle();
    const reportSortKey = dragHandle.onSortKey;
    useLayoutEffect(() => {
        if (reportSortKey === undefined) return;
        reportSortKey(canSort ? columnId : "");
        return () => reportSortKey(undefined);
    }, [reportSortKey, columnId, canSort]);

    const titleNode = <span className="min-w-0 truncate">{title}</span>;

    const gripNode = dragHandle.isDraggable ? <ColumnDragGrip /> : null;
    const menu = dragHandle.menu;
    const hasGridActions = menu !== undefined && (menu.movable || menu.pinSide !== null || menu.resizable);

    if (!canSort && !hasGridActions && onHide === undefined) {
        return (
            <span
                title={typeof title === "string" ? title : undefined}
                className={cn("flex w-full min-w-0 items-center gap-1 [th.text-end_&]:flex-row-reverse", className)}
            >
                {titleNode}
                {gripNode}
            </span>
        );
    }

    const isActive = canSort && sort !== undefined && sort.id === columnId;
    const direction = isActive ? sort.direction : undefined;

    const Icon = triggerIcon(canSort, direction);
    const state = triggerState(canSort, direction, {
        asc: t("sortedAsc"),
        desc: t("sortedDesc"),
        sortable: t("sortHint"),
        menu: t("menu"),
    });

    return (
        <span className={cn("flex w-full min-w-0 items-center gap-1 [th.text-end_&]:flex-row-reverse", className)}>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <button
                            type="button"
                            {...props}
                            data-table-head-trigger=""
                            data-sort-active={direction}
                            title={typeof title === "string" ? `${title} · ${state}` : state}
                            className={cn(TABLE_HEAD_TRIGGER_CLASS, isActive && "text-foreground")}
                        >
                            {titleNode}
                            {/** The state rides along for screen readers; `aria-sort` on the cell says the same. */}
                            <span className="sr-only">{state}</span>
                            <Icon
                                className={cn(tableSortGlyphClass(isActive), "[[data-popup-open]_&]:opacity-100")}
                                aria-hidden="true"
                            />
                        </button>
                    )}
                />
                <DropdownMenuContent align="end" className="min-w-44">
                    {canSort && (
                        <>
                            <DropdownMenuItem
                                onClick={() => onSort({ id: columnId, direction: "asc" })}
                                className={cn(direction === "asc" && "text-foreground")}
                            >
                                <ArrowUp className="size-3.5" aria-hidden="true" />
                                {labels.asc}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => onSort({ id: columnId, direction: "desc" })}
                                className={cn(direction === "desc" && "text-foreground")}
                            >
                                <ArrowDown className="size-3.5" aria-hidden="true" />
                                {labels.desc}
                            </DropdownMenuItem>
                            {isActive && sort?.isDefault !== true && (
                                <DropdownMenuItem onClick={() => onSort(undefined)}>
                                    <X className="size-3.5" aria-hidden="true" />
                                    {t("clearSort")}
                                </DropdownMenuItem>
                            )}
                        </>
                    )}
                    {menu !== undefined && hasGridActions && (
                        <>
                            {canSort && <DropdownMenuSeparator />}
                            {menu.movable && (
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                        <MoveHorizontal className="size-3.5" aria-hidden="true" />
                                        {t("move")}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                        <DropdownMenuItem disabled={!menu.canMove("left")} onClick={() => menu.move("left")}>
                                            <ArrowLeft className="size-3.5" aria-hidden="true" />
                                            {t("moveLeft")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={!menu.canMove("right")} onClick={() => menu.move("right")}>
                                            <ArrowRight className="size-3.5" aria-hidden="true" />
                                            {t("moveRight")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={!menu.canMove("start")} onClick={() => menu.move("start")}>
                                            <ChevronsStart className="size-3.5" aria-hidden="true" />
                                            {t("moveStart")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={!menu.canMove("end")} onClick={() => menu.move("end")}>
                                            <ChevronsEnd className="size-3.5" aria-hidden="true" />
                                            {t("moveEnd")}
                                        </DropdownMenuItem>
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                            )}
                            {menu.pinSide !== null && (
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                        <Pin className="size-3.5" aria-hidden="true" />
                                        {t("pin")}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                        <DropdownMenuItem disabled={menu.pinSide === "start"} onClick={() => menu.pin("start")}>
                                            <PanelStart className="size-3.5" aria-hidden="true" />
                                            {t("pinStart")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={menu.pinSide === "end"} onClick={() => menu.pin("end")}>
                                            <PanelEnd className="size-3.5" aria-hidden="true" />
                                            {t("pinEnd")}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem disabled={menu.pinSide === "none"} onClick={() => menu.pin("none")}>
                                            <PinOff className="size-3.5" aria-hidden="true" />
                                            {t("unpin")}
                                        </DropdownMenuItem>
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                            )}
                            {menu.resizable && (
                                <>
                                    <DropdownMenuItem onClick={menu.autoFit}>
                                        <UnfoldHorizontal className="size-3.5" aria-hidden="true" />
                                        {t("autoFit")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={menu.resetWidth}>
                                        <RotateCcw className="size-3.5" aria-hidden="true" />
                                        {t("resetWidth")}
                                    </DropdownMenuItem>
                                </>
                            )}
                        </>
                    )}
                    {onHide !== undefined && (
                        <>
                            {(canSort || hasGridActions) && <DropdownMenuSeparator />}
                            <DropdownMenuItem onClick={onHide}>
                                <EyeOff className="size-3.5" aria-hidden="true" />
                                {labels.hide}
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {gripNode}
        </span>
    );
}

function triggerIcon(canSort: boolean, direction: "asc" | "desc" | undefined) {
    if (!canSort) return ChevronDown;
    if (direction === "asc") return ArrowUp;
    if (direction === "desc") return ArrowDown;
    return ArrowUpDown;
}

/** What the trigger does or shows, for its tooltip and screen readers: the sort state, else the menu. */
function triggerState(
    canSort: boolean,
    direction: "asc" | "desc" | undefined,
    words: { asc: string; desc: string; sortable: string; menu: string },
): string {
    if (!canSort) return words.menu;
    if (direction === "asc") return words.asc;
    if (direction === "desc") return words.desc;
    return words.sortable;
}

/**
 * Hover-revealed drag handle. Reads the active sortable's listeners from
 * {@link useColumnDragHandle} so this same component plugs into any `<th>` that registered
 * with `<ColumnDragHandleProvider>`. Stays transparent until the row is hovered so the header
 * isn't visually cluttered when nothing is being moved.
 */
function ColumnDragGrip() {
    const t = useTranslations("DataGrid.columns");
    const handle = useColumnDragHandle();
    if (!handle.isDraggable) return null;
    return (
        <button
            type="button"
            {...(handle.attributes ?? {})}
            {...(handle.listeners ?? {})}
            aria-label={t("dragHandle")}
            data-column-focus=""
            className={cn(
                "relative z-10 ms-auto grid size-4 shrink-0 cursor-grab touch-none place-items-center text-transparent outline-none transition-colors",
                "rounded-sm hover:!text-foreground focus-visible:!text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring group-hover/header:text-muted-foreground",
                handle.isDragging && "!text-foreground cursor-grabbing",
            )}
        >
            <GripVertical className="size-3.5" aria-hidden="true" />
        </button>
    );
}
