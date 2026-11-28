"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cn } from "@calibra/shared";
import { useTranslations } from "next-intl";
import { type ComponentProps, createContext, type ReactNode, useContext, useRef } from "react";

import { X } from "../icons";

/**
 * Whether the current subtree renders inside an already-open modal panel (a sheet or a dialog).
 *
 * Base UI links a dialog opened from inside another dialog's React tree to its parent and SKIPS the
 * child's backdrop — it assumes the parent already dimmed the page. That holds for a dialog inside a
 * dialog, but a confirm or a date picker opened inside a sheet then floats over an undimmed sheet and
 * reads as part of it. `SheetContent` / `DialogContent` mark their subtree with this scope so nested
 * modal content can force-render its own backdrop.
 */
const NestedOverlayContext = createContext(false);

/** Marks everything below as rendering inside an open modal panel. Applied by the modal content parts. */
export function NestedOverlayScope({ children }: { children: ReactNode }) {
    return <NestedOverlayContext.Provider value={true}>{children}</NestedOverlayContext.Provider>;
}

/** Whether this component renders inside an open modal panel (sheet or dialog content). */
export function useInsideOverlay(): boolean {
    return useContext(NestedOverlayContext);
}

/**
 * Keep a modal's children stable through its exit animation.
 *
 * A controlled modal has a *requested* state (the `open` flag) and an *effective* state (what is on
 * screen, usually derived from transient parent state — the selected row, a fetched record). Base UI
 * keeps the popup mounted through its exit transition, but the parent typically clears that state in
 * the same render it flips `open` to false, so the popup would slide out empty. This hook captures the
 * children of every open render and keeps handing them back once `open` turns false, until Base UI
 * unmounts the popup. Uncontrolled roots (`open === undefined`) pass straight through.
 */
export function useFrozenChildren<T>(open: boolean | undefined, children: T): T {
    const frozen = useRef(children);
    /* oxlint-disable react/refs -- deliberate render-phase capture + read: the ref mirrors the last open frame's children so the exit animation keeps them */
    if (open !== false) {
        frozen.current = children;
    }
    return open === false ? frozen.current : children;
    /* oxlint-enable react/refs */
}

export interface OverlayCloseButtonProps extends Omit<ComponentProps<typeof BaseDialog.Close>, "children" | "className"> {
    className?: string;
    /** Overrides the localized "Close" label. */
    label?: string;
    /** `md` (sheet, 36px hit target) or `sm` (dialog, 32px). Both share one visual language. */
    size?: "sm" | "md";
}

/**
 * The corner × shared by `Sheet` and `Dialog`, so both modal surfaces close the same way: muted icon,
 * soft hover fill, and a ring without `ring-offset` (an offset paints a background-coloured halo that
 * reads as a white ring in dark mode). The label is localized through the `PanelKit` catalog.
 */
export function OverlayCloseButton({ className, label, size = "md", ...props }: OverlayCloseButtonProps) {
    const t = useTranslations("PanelKit");
    const text = label ?? t("close");
    return (
        <BaseDialog.Close
            aria-label={text}
            className={cn(
                "absolute end-3 top-3 inline-flex items-center justify-center rounded-md",
                size === "md" ? "size-9" : "size-8",
                "border border-transparent bg-transparent text-muted-foreground outline-none",
                "transition-colors duration-(--duration-fast) hover:bg-muted hover:text-foreground motion-reduce:transition-none",
                "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40",
                "disabled:pointer-events-none disabled:opacity-50",
                className,
            )}
            {...props}
        >
            <X className={size === "md" ? "size-5" : "size-4"} aria-hidden="true" />
        </BaseDialog.Close>
    );
}
OverlayCloseButton.displayName = "OverlayCloseButton";
