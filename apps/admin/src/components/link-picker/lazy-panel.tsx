"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "#/components/ui/skeleton";

/**
 * The picker panel behind a lazy boundary: it (search, keyboard model, tree, paste handling) is
 * only downloaded when a merchant first opens a picker, never with the form that holds the field.
 * The placeholder is the panel's own frame (search row, filter chips, the fixed-height list and
 * the hint row), so the popover does not change size when the real panel swaps in.
 */
export const LazyLinkPickerPanel = dynamic(() => import("./link-picker-panel").then((m) => m.LinkPickerPanel), {
    ssr: false,
    loading: () => <LinkPickerPanelPlaceholder />,
});

export function LinkPickerPanelPlaceholder() {
    return (
        <div className="flex w-full flex-col" aria-busy="true">
            <div className="flex flex-col gap-2 border-border border-b p-2">
                <Skeleton className="h-9 w-full" />
                <div className="flex gap-1">
                    {Array.from({ length: 5 }, (_, index) => (
                        <Skeleton key={index} className="h-6 w-14 rounded-full" />
                    ))}
                </div>
            </div>
            <div className="flex h-80 flex-col p-1">
                {Array.from({ length: 7 }, (_, index) => (
                    <div key={index} className="flex h-11 items-center gap-2.5 px-2">
                        <Skeleton className="size-8 rounded-md" />
                        <span className="flex flex-1 flex-col gap-1.5">
                            <Skeleton className="h-3 w-2/5" />
                            <Skeleton className="h-2.5 w-1/4" />
                        </span>
                    </div>
                ))}
            </div>
            <div className="hidden h-[1.6875rem] border-border border-t pointer-fine:block" />
        </div>
    );
}
