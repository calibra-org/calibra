import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * The rule under a page's tabs (list status tabs, the analytics report tabs): a solid `border` hairline
 * that runs edge to edge of `<main>` (out through its gutter and, on a screen wider than the content
 * column, across the canvas beside the column) while the tabs and everything below them (toolbar,
 * table) stay in the column. The tabs switch what the whole page shows, so their rule spans the page;
 * the toolbar belongs to the tab's content and doesn't. Panel-kit's `bleed-rule` paints it: a
 * `border-image` outset that `<main>` clips, so it never adds scroll width.
 */
export const PAGE_TABS_RULE = "bleed-rule";

/**
 * A page-level tab row: the tabs (a `CountTabs` with `placement="page"` renders this itself) and an
 * optional trailing control on the same rule, such as orders' «وضعیت‌های دیگر» menu.
 */
export function PageTabsBar({
    children,
    trailing,
    className,
}: {
    children: ReactNode;
    trailing?: ReactNode;
    className?: string;
}) {
    return (
        <div data-slot="page-tabs" className={cn("flex min-w-0 items-end gap-3", PAGE_TABS_RULE, className)}>
            <div className="min-w-0 flex-1">{children}</div>
            {trailing !== undefined ? <div className="flex shrink-0 items-center pb-0.5">{trailing}</div> : null}
        </div>
    );
}
