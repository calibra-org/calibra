"use client";

import type { ReactNode } from "react";

import { SheetBody, SheetFooter } from "#/components/ui/sheet";

import { StackedSheet, type StackedSheetProps } from "./stacked-sheet";

export interface StackedDetailSheetProps extends Omit<StackedSheetProps, "title"> {
    /** Header title (required — a detail sheet always has the standard header). */
    title: ReactNode;
    /** Pinned footer below the scrolling body. */
    footer?: ReactNode;
}

/** A stacked layer with the house detail chrome: standard header, scrolling body, optional pinned footer. */
export function StackedDetailSheet({ footer, children, ...props }: StackedDetailSheetProps) {
    return (
        <StackedSheet {...props}>
            <SheetBody>{children}</SheetBody>
            {footer === undefined ? null : <SheetFooter>{footer}</SheetFooter>}
        </StackedSheet>
    );
}
