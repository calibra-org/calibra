import type { KeyboardEvent } from "react";

import { Skeleton } from "#/components/ui/skeleton";

/**
 * The popup's height cap: 32rem, or less when the trigger leaves less room below it (Base UI's
 * Positioner publishes `--available-height`). The list gets the same cap minus the pinned 3rem
 * header, the 2.75rem "view all" footer and the borders, so it scrolls instead of spilling out.
 */
export const NOTIFICATIONS_POPUP_MAX_HEIGHT = "max-h-[min(32rem,var(--available-height))]";
export const NOTIFICATIONS_LIST_MAX_HEIGHT = "max-h-[calc(min(32rem,var(--available-height))-3rem-2.75rem-3px)]";

/** First-load placeholder: three rows shaped like the real ones, so the popup doesn't jump. */
export function NotificationSkeleton() {
    return (
        <div className="flex flex-col" aria-hidden="true">
            {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-start gap-3 py-2.5 ps-6 pe-4">
                    <Skeleton className="size-7 shrink-0 rounded-full" />
                    <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-2/3" />
                        <Skeleton className="h-3 w-1/2" />
                        <Skeleton className="h-3 w-1/4" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/** The panel's own frame while its code arrives, so the popup doesn't jump. */
export function NotificationPanelPlaceholder() {
    return (
        <div aria-busy="true">
            <div className="flex h-11 items-center border-border border-b px-4">
                <Skeleton className="h-4 w-24" />
            </div>
            <NotificationSkeleton />
            <div className="h-11 border-border border-t" />
        </div>
    );
}

/** Marks every row so arrow keys can walk them in DOM order. */
export const NOTIFICATION_ROW_ATTR = "data-notification-row";

/**
 * Arrow keys move between rows (Home / End jump to the ends); from anywhere else in the popup,
 * ArrowDown enters the list. Tab still walks the header button, the rows and "load more".
 */
export function handleNotificationKeys(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[${NOTIFICATION_ROW_ATTR}]`));
    if (rows.length === 0) return;
    const current = rows.indexOf(document.activeElement as HTMLElement);
    if (current === -1 && event.key !== "ArrowDown") return;
    event.preventDefault();
    let next = 0;
    if (event.key === "End") next = rows.length - 1;
    else if (event.key === "ArrowDown") next = current === -1 ? 0 : Math.min(rows.length - 1, current + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, current - 1);
    rows[next]?.focus();
}
