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
 * The table header (spec §4.6): 40px labels over a rule. Its fill, rule and label colour read the
 * optional `--table-header` / `--table-rule` / `--table-header-foreground` hooks (the admin sets a
 * card-white header, a hairline rule and low-tier labels) and fall back to the inset band, the
 * `--border-strong` rule and `--muted-foreground` labels. Header rows drop the body rows' 44px
 * floor and hover tint.
 */
function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
    return (
        <thead
            data-slot="table-header"
            className={cn(
                "bg-[hsl(var(--table-header,var(--inset)))] [&_tr]:h-auto [&_tr]:border-[hsl(var(--table-rule,var(--border-strong)))] [&_tr]:border-b [&_tr]:hover:bg-transparent",
                className,
            )}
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

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
    return (
        <th
            data-slot="table-head"
            className={cn(
                "h-10 whitespace-nowrap px-3 text-start align-middle font-medium text-meta text-[hsl(var(--table-header-foreground,var(--muted-foreground)))] first:ps-4 last:pe-4 [&:has([role=checkbox])]:pe-0 [&>[role=checkbox]]:translate-y-[2px]",
                className,
            )}
            {...props}
        />
    );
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
