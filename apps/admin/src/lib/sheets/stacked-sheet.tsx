"use client";

import type { ReactNode } from "react";

import {
    SHEET_SIZE_WIDTH,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetRoot,
    type SheetSize,
    SheetTitle,
} from "#/components/ui/sheet";

import { useStackedSheetRoot } from "./stack";

export interface StackedSheetProps {
    /** Whether this layer is open (from the sheet controller). */
    open: boolean;
    /** Called when the sheet asks to close (Esc, backdrop, ×). Buried-layer dismissals are filtered out. */
    onOpenChange: (open: boolean) => void;
    /**
     * Standard header title, rendered eagerly so a panel opened from a click is titled before its lazy
     * body resolves. Omit it when the content owns its header (it must then render a `SheetTitle`).
     */
    title?: ReactNode;
    /** Supporting copy under the title; ignored without `title`. */
    description?: ReactNode;
    /** Width preset. Defaults to `lg` (28rem). */
    size?: SheetSize;
    /**
     * Custom max inline size when no preset fits. The peek math reads this, so a stacked panel that
     * needs a non-preset width must declare it here rather than via `className`.
     */
    width?: string;
    /** Extra popup classes (padding, overflow). Don't set `max-w-*` here — use `size` / `width`. */
    className?: string;
    /** Render the corner close button. Defaults to `true`. */
    withCloseButton?: boolean;
    children: ReactNode;
}

/**
 * A stacked (`?sheets=`) layer whose content supplies its own body and footer — form sheets, previews
 * with a bespoke header. Adds the stack behaviors (buried-dismiss guard, width-compensated peek,
 * stack z order) on top of the panel-kit sheet and nothing else. Use `StackedDetailSheet` when
 * the content is just a scrolling body under a standard header.
 */
export function StackedSheet({
    open,
    onOpenChange,
    title,
    description,
    size = "lg",
    width,
    className,
    withCloseButton = true,
    children,
}: StackedSheetProps) {
    const resolvedWidth = width ?? SHEET_SIZE_WIDTH[size];
    const root = useStackedSheetRoot(open, resolvedWidth, onOpenChange);
    return (
        <SheetRoot open={open} onOpenChange={root.onOpenChange}>
            <SheetContent
                side="end"
                width={resolvedWidth}
                style={root.style}
                stackIndex={root.stackIndex}
                withCloseButton={withCloseButton}
                className={className}
            >
                {title === undefined ? null : (
                    <SheetHeader>
                        <SheetTitle>{title}</SheetTitle>
                        {description === undefined ? null : <SheetDescription>{description}</SheetDescription>}
                    </SheetHeader>
                )}
                {children}
            </SheetContent>
        </SheetRoot>
    );
}
