import type * as React from "react";

import { cn } from "./lib/cn";

function Table({ className, ...props }: React.ComponentProps<"table">) {
    return (
        <div data-slot="table-container" className="relative w-full overflow-x-auto">
            <table data-slot="table" className={cn("w-full caption-bottom text-ui", className)} {...props} />
        </div>
    );
}

/**
 * The table header row group. The band, the rule under it and the column separators are painted on
 * each header cell ({@link TABLE_HEAD_CLASS}), not here: a sticky `<th>` carries its own paint, while
 * a `<thead>` fill or a collapsed `<tr>` border stays behind when the header rides over scrolled
 * rows. Header rows drop the body rows' 44px floor, border and hover tint.
 */
function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
    return (
        <thead
            data-slot="table-header"
            className={cn("[&_tr]:h-auto [&_tr]:border-0 [&_tr]:hover:bg-transparent", className)}
            {...props}
        />
    );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
    return <tbody data-slot="table-body" className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
    return (
        <tfoot
            data-slot="table-footer"
            className={cn("border-t bg-inset font-medium [&>tr]:last:border-b-0", className)}
            {...props}
        />
    );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
    return (
        <tr
            data-slot="table-row"
            className={cn(
                /** `h-11` is a floor, not a clamp: a table row is never shorter than 44px and grows to a two-line cell. */
                "h-11 border-border-subtle border-b transition-colors hover:bg-accent data-[state=selected]:bg-selected data-[state=selected]:hover:bg-selected-hover",
                /** A loading row (it holds skeletons) is a placeholder, not a row: no hover tint, no pointer. */
                "has-[[data-slot=skeleton]]:pointer-events-none",
                className,
            )}
            {...props}
        />
    );
}

/**
 * The anatomy every operator-panel table header cell shares (spec §4.6). The data grid, the simple
 * tables, this `Table` and the hand-rolled tables all render their header cells through
 * {@link TableHead}.
 *
 * - **Paint** comes from `table-head.css` (keyed on `data-slot="table-head"`, imported by both
 *   panels' `globals.css`): the opaque tinted band (`--table-header`), the 1px `--table-rule` at the
 *   foot, the inset 1px `--table-separator` tick on the inline-end edge (mirrored under RTL, none
 *   after the last cell), and the `--table-header-hover` step under the pointer when the cell holds
 *   a {@link TABLE_HEAD_TRIGGER_CLASS} control.
 * - **Label.** `text-meta` 500 in `--table-header-foreground` (console fallback `--muted-foreground`).
 *
 * The height is the cozy 40px; the data grid swaps it per density.
 */
export const TABLE_HEAD_CLASS = cn(
    "group/table-head relative h-10 whitespace-nowrap px-3 text-start align-middle font-medium text-meta first:ps-4 last:pe-4",
    "text-[hsl(var(--table-header-foreground,var(--muted-foreground)))]",
    /** The select-all checkbox centres on the band like the row checkboxes under it (no baseline nudge). */
    "[&:has([role=checkbox])]:pe-0 [&>[role=checkbox]]:align-middle",
);

/**
 * The control that makes a header cell interactive (a sort button, a column-menu trigger): label and
 * glyph in one inline row whose hit area stretches over the whole cell (an `::after` overlay), so the
 * band's hover, the pointer and a click all cover the cell, not only the label. Keyboard focus draws
 * an inset `--ring` outline around the cell. Mark the control `data-table-head-trigger`: the hit
 * area, the focus outline and the band's hover live in `table-head.css`, keyed on it. In an
 * end-aligned cell (`text-end`, a numeric column) the glyph moves to the label's inline-start side,
 * so the label lines up with the figures under it.
 */
export const TABLE_HEAD_TRIGGER_CLASS = cn(
    "inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle font-medium text-meta outline-none transition-colors",
    "group-hover/table-head:text-foreground data-[popup-open]:text-foreground [th.text-end_&]:flex-row-reverse",
);

/**
 * The sort glyph beside a header label: the sorted column's arrow in high text, always shown; an
 * unsorted sortable column's neutral double arrow only on hover or focus (always on touch).
 */
export function tableSortGlyphClass(active: boolean): string {
    return cn(
        "size-3.5 shrink-0 transition-opacity",
        active
            ? "text-foreground"
            : "opacity-0 group-hover/table-head:opacity-100 group-focus-within/table-head:opacity-100 pointer-coarse:opacity-100",
    );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
    return <th data-slot="table-head" className={cn(TABLE_HEAD_CLASS, className)} {...props} />;
}

/**
 * A body cell. Its type scope runs `text-ui` on an 18px line and `text-meta` on a 16px line, so a
 * two-line stack (a label over its share, a value over a delta) is 34px and its row about 56px.
 * Inline controls centre on the line instead of sitting on its baseline.
 */
function TableCell({ className, ...props }: React.ComponentProps<"td">) {
    return (
        <td
            data-slot="table-cell"
            className={cn(
                "whitespace-nowrap px-3 py-2.5 align-middle [--text-ui--line-height:1.125rem] [--text-meta--line-height:1rem] leading-(--text-ui--line-height) [&>*]:align-middle",
                "first:ps-4 last:pe-4 [&:has([role=checkbox])]:pe-0 [&>[role=checkbox]]:translate-y-[2px]",
                className,
            )}
            {...props}
        />
    );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
    return <caption data-slot="table-caption" className={cn("mt-4 text-meta text-muted-foreground", className)} {...props} />;
}

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow };
