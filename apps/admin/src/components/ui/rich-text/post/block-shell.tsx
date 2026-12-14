"use client";

import { NodeViewWrapper } from "@tiptap/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "#/lib/utils";

/**
 * Whether focus is inside a block's view, popups included: React's focus events bubble through
 * portals, so a select or a picker the block opened still counts as inside. A blur waits a frame
 * for the focus that follows it (moving from a trigger into its popup is a blur, then a focus).
 */
export function useFocusWithin(): { focused: boolean; onFocus: () => void; onBlur: () => void } {
    const [focused, setFocused] = useState(false);
    const pending = useRef<number | null>(null);
    useEffect(
        () => () => {
            if (pending.current !== null) cancelAnimationFrame(pending.current);
        },
        [],
    );
    return {
        focused,
        onFocus: () => {
            if (pending.current !== null) cancelAnimationFrame(pending.current);
            pending.current = null;
            setFocused(true);
        },
        onBlur: () => {
            if (pending.current !== null) cancelAnimationFrame(pending.current);
            pending.current = requestAnimationFrame(() => {
                pending.current = null;
                setFocused(false);
            });
        },
    };
}

export interface BlockShellProps {
    /** ProseMirror selected the block (a click on it, or the arrow keys onto it). */
    selected: boolean;
    /** The text can change: without it the block shows as content only, never its controls. */
    editable: boolean;
    /** The block's name, for its floating toolbar («کارت محصول»). */
    label: string;
    /**
     * The block's controls, in a small floating bar while it is selected or holds the focus. The bar
     * straddles the block's top edge at its inline end, in the block's own margin, so it never covers
     * the text above (a click there still lands in the text).
     */
    toolbar?: ReactNode;
    /** Forms the block needs while it is active (a product search, a link), under the preview. */
    tray?: ReactNode;
    /** Keep {@link tray} open even when the block is not active (an empty block whose only job is picking). */
    trayAlways?: boolean;
    /** The block counts as active for another reason (the caret is in a callout's text). */
    active?: boolean;
    as?: "div" | "aside" | "figure" | "section";
    className?: string;
    /** Extra attributes for the wrapper (`data-tone`). */
    data?: Record<`data-${string}`, string | undefined>;
    children: ReactNode;
}

/**
 * The frame of a post block in the editor: the block reads as document content, a preview of what
 * the storefront shows, not as a settings card. Its controls appear only while it is the block being
 * worked on (selected, the caret in it, or the focus in one of its controls): a small floating
 * toolbar on its top edge, and a quiet tray of forms under it when the block needs one. A block can
 * also show controls in its own header while active (`group-data-[active]/block:`). The active
 * block gets a thin selection ring; a hovered one a hairline.
 */
export function BlockShell({
    selected,
    editable,
    label,
    toolbar,
    tray,
    trayAlways = false,
    active: activeElse = false,
    as = "div",
    className,
    data,
    children,
}: BlockShellProps) {
    const focus = useFocusWithin();
    const active = editable && (selected || focus.focused || activeElse);
    return (
        <NodeViewWrapper
            as={as}
            {...data}
            data-post-block=""
            data-active={active || undefined}
            onFocus={focus.onFocus}
            onBlur={focus.onBlur}
            className={cn(
                "group/block relative my-7 rounded-lg outline-offset-6 transition-[outline-color] duration-150 motion-reduce:transition-none",
                editable && "outline-1 outline-transparent hover:outline-border",
                active && "outline-2 outline-selected-edge hover:outline-selected-edge",
                className,
            )}
        >
            {active && toolbar !== undefined && (
                <div
                    contentEditable={false}
                    role="toolbar"
                    aria-label={label}
                    className="absolute end-3 top-0 z-[5] flex max-w-[calc(100%-1.5rem)] -translate-y-1/2 flex-wrap items-center justify-end gap-1 rounded-lg border border-border bg-popover p-1 text-ui shadow-popover"
                    data-block-toolbar=""
                >
                    {toolbar}
                </div>
            )}
            {children}
            {editable && tray !== undefined && (active || trayAlways) && (
                <div contentEditable={false} className="mt-3 flex flex-col gap-3 rounded-md bg-inset p-3" data-block-tray="">
                    {tray}
                </div>
            )}
        </NodeViewWrapper>
    );
}

/** A hairline between groups of a block toolbar. */
export function ToolbarDivider() {
    return <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />;
}

/**
 * Text that belongs to the block and is typed in place (a note under a product card, a video's
 * caption, a grid's title): a borderless field in the document's type. Empty and inactive, it is
 * not shown at all, so an unused note never reads as a form.
 */
export const INLINE_FIELD =
    "w-full min-w-0 rounded-sm bg-transparent outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring read-only:cursor-default";
