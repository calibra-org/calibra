"use client";

import { fillFrameClass, pageHeightEstimate, StableHeight } from "@calibra/panel-kit";
import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/** `.console-table` row (~48px) and header band (40px): the page floor's estimate until a full page is measured. */
const ROW_HEIGHT = 48;
const HEADER_HEIGHT = 40;

/**
 * Height-stable frame for a console list: wrap the table *and* its empty / error state, with the
 * pager outside below. While `busy` (`isPlaceholderData`) the previous rows stay dimmed at a frozen
 * height; when the next view lands the frame takes its new height and the pager and everything
 * below glide there by `transform` (a `"slide"` settle — no layout shift), it keeps a full page's
 * height while the total exceeds one page, and an empty result keeps the height it replaced — so
 * nothing below jumps on a tab / filter / sort / page switch. Render rows through panel-kit's
 * `SettledTableBody` so a new view's rows mount fresh instead of sliding.
 */
export function ListFrame({
    busy,
    rows,
    meta,
    pending = false,
    className,
    children,
}: {
    busy: boolean;
    /** Rows on the current page. */
    rows: number;
    /** The list envelope's pagination (`undefined` until the first page lands, or for unpaginated lists). */
    meta?: { limit: number; total: number } | undefined;
    /** First load in flight (`isPending`): an empty `rows` is not an empty result yet. */
    pending?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <StableHeight
            busy={busy}
            page={meta === undefined ? undefined : { rows, limit: meta.limit, total: meta.total }}
            minHeight={
                meta === undefined
                    ? undefined
                    : pageHeightEstimate({ limit: meta.limit, rowHeight: ROW_HEIGHT, chrome: HEADER_HEIGHT })
            }
            hold={!pending && rows === 0}
            settle="slide"
            aria-busy={busy || undefined}
            className={cn(
                "transition-opacity duration-(--duration-fast) motion-reduce:transition-none",
                /**
                 * On a `<FillPage>` the frame takes the height left under the filters, the panel fills
                 * it and the table container scrolls both ways under the sticky header (`.console-table`),
                 * so the pager below stays in view.
                 */
                fillFrameClass,
                "fill-page:[&>.mission-panel]:flex fill-page:[&>.mission-panel]:min-h-0 fill-page:[&>.mission-panel]:flex-col",
                "fill-page:[&_[data-slot=table-container]]:min-h-0 fill-page:[&_[data-slot=table-container]]:overflow-auto",
                busy && "opacity-60 delay-150",
                className,
            )}
        >
            {children}
        </StableHeight>
    );
}
