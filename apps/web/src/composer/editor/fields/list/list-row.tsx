"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId } from "react";

import { cn, FOCUS_RING } from "../../ui";
import type { SortableRowProps } from "../footer/sortable";

/**
 * One item of a settings list (a footer link, a promise, …) as a calm, compact row: drag handle ·
 * leading glyph · its name (and a quiet second line) · a chevron. The row is a disclosure: pressing
 * it opens the item's editor right under it (only that row grows), pressing again closes it. The
 * resting state shows no remove / open buttons: those live in the editor. Rendered inside a
 * `SortableList` row, so reordering stays drag and drop (pointer, touch, keyboard).
 */
export function ListRow({
    sortable,
    leading,
    title,
    titleMuted = false,
    meta,
    end,
    open,
    onOpenChange,
    toggleLabel,
    children,
    testId,
}: {
    sortable: SortableRowProps;
    leading: ReactNode;
    /** The item's name in the editor's content language. */
    title: ReactNode;
    /** The name is a fallback (the target's own name, another language): drawn quieter. */
    titleMuted?: boolean;
    /** A second line (where the link goes). */
    meta?: ReactNode;
    /** Small status at the row's end (the missing-language tag). */
    end?: ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The disclosure's accessible name ("Edit link «Cart»"). */
    toggleLabel: string;
    children: ReactNode;
    testId?: string;
}) {
    const panelId = useId();
    return (
        <li
            ref={sortable.rowProps.ref}
            style={sortable.rowProps.style}
            data-open={open || undefined}
            data-testid={testId}
            className={cn(
                "rounded-control transition-colors",
                open ? "bg-muted/50" : "hover:bg-muted/50",
                sortable.dragging && "relative z-10 bg-surface shadow-float",
            )}
        >
            <div className="flex min-h-11 items-center gap-0.5 pe-1">
                {sortable.handle}
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={toggleLabel}
                    onClick={() => onOpenChange(!open)}
                    className={cn(
                        "flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-control py-1.5 ps-1 pe-1 text-start",
                        FOCUS_RING,
                    )}
                >
                    <span className="grid size-7 shrink-0 place-items-center rounded-control bg-surface text-muted-foreground shadow-xs">
                        {leading}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                        <span
                            className={cn(
                                "truncate text-body-sm leading-5",
                                titleMuted ? "text-muted-foreground" : "font-medium text-foreground",
                            )}
                        >
                            {title}
                        </span>
                        {meta ? <span className="truncate text-caption leading-4 text-muted-foreground">{meta}</span> : null}
                    </span>
                    {end}
                    <ChevronDown
                        aria-hidden="true"
                        className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
                    />
                </button>
            </div>
            {open ? (
                <div id={panelId} className="flex flex-col gap-3 px-2 pt-1 pb-3 motion-popover">
                    {children}
                </div>
            ) : null}
        </li>
    );
}
