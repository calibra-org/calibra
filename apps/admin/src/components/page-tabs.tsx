import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * The rule under a page's tabs (list status tabs, the analytics report tabs): a solid `border` hairline
 * that runs edge to edge, out through `<main>`'s padding (`px-4`, `md:px-6`), while the tabs and
 * everything below them (toolbar, table) stay in the content width. The tabs switch what the whole
 * page shows, so their rule spans the page; the toolbar belongs to the tab's content and doesn't.
 */
export const PAGE_TABS_RULE = "-mx-4 border-border border-b px-4 md:-mx-6 md:px-6";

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
