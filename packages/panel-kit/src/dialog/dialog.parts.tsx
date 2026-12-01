"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";

import { cn } from "../lib/cn";
import { useEnterAnimatedOpen } from "../lib/motion";
import { NestedOverlayScope, OverlayCloseButton, useFrozenChildren, useInsideOverlay } from "../lib/overlay";
import { Skeleton } from "../skeleton";

/**
 * Root of a dialog. Freezes its children through the exit animation (`useFrozenChildren`) and defers a
 * mount-time `open` by one frame (`useEnterAnimatedOpen`) so the enter animation always plays.
 */
export function DialogRoot({ children, ...props }: ComponentProps<typeof BaseDialog.Root>) {
    const open = useEnterAnimatedOpen(props.open);
    const frozen = useFrozenChildren(open, children);
    return (
        <BaseDialog.Root data-slot="dialog-root" {...props} open={open}>
            {frozen}
        </BaseDialog.Root>
    );
}
DialogRoot.displayName = "DialogRoot";

export function DialogTrigger(props: ComponentProps<typeof BaseDialog.Trigger>) {
    return <BaseDialog.Trigger data-slot="dialog-trigger" {...props} />;
}
DialogTrigger.displayName = "DialogTrigger";

export function DialogPortal(props: ComponentProps<typeof BaseDialog.Portal>) {
    return <BaseDialog.Portal {...props} />;
}
DialogPortal.displayName = "DialogPortal";

export function DialogClose(props: ComponentProps<typeof BaseDialog.Close>) {
    return <BaseDialog.Close data-slot="dialog-close" {...props} />;
}
DialogClose.displayName = "DialogClose";

export interface DialogContentProps extends ComponentProps<typeof BaseDialog.Popup> {
    /** Hide the built-in × close affordance. Esc + backdrop click still close the dialog. */
    hideClose?: boolean;
    /** Width cap (spec §6.9): `sm` 400, `md` 480 (default), `lg` 640, `xl` 800px. */
    size?: "sm" | "md" | "lg" | "xl";
    /** Extra classes for the backdrop (scrim). */
    backdropClassName?: string;
    /** Overrides the localized close-button label. */
    closeLabel?: string;
}

const SIZE_CLASS: Record<NonNullable<DialogContentProps["size"]>, string> = {
    sm: "max-w-[25rem]",
    md: "max-w-[30rem]",
    lg: "max-w-[40rem]",
    xl: "max-w-[50rem]",
};

/**
 * Shared modal backdrop for `Dialog`, `AlertDialog` and the command palette: the mellow `bg-overlay`
 * scrim, fading on the overlay curve. Class string only — each primitive renders its own Base UI
 * `Backdrop` part.
 *
 * Deliberately no `backdrop-filter`: a full-viewport blur makes the compositor re-blur the whole page
 * beneath it on every repaint inside the dialog (a highlighted row, the caret, a spinner) and on every
 * frame of the fade, which halved the palette's frame rate over a data grid.
 */
export const MODAL_BACKDROP_CLASS = cn(
    "fixed inset-0 z-(--z-modal) bg-overlay",
    "transition-opacity duration-(--duration-overlay) ease-overlay data-[ending-style]:duration-(--duration-quick)",
    "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
);

/**
 * Shared modal popup geometry + motion for `Dialog` and `AlertDialog`.
 *
 * - Centered with `inset-0 m-auto h-fit` (not a `-50%` translate), capped at the viewport height minus
 *   a gutter, as a flex column — so tall content never spills off-screen; the body slot scrolls.
 * - Motion uses the individual `translate` / `scale` properties, never `transform`, so the utilities
 *   compose. Enter rises from `-0.75rem` / 96%; exit is shorter and subtler (`-0.375rem` / 97%) and
 *   faster, which reads as a dismissal instead of a rewind.
 * - `prefers-reduced-motion` keeps the fade only (no rise, no scale), so the dialog still visibly
 *   arrives and leaves instead of popping.
 */
export const MODAL_POPUP_CLASS = cn(
    "fixed inset-0 z-(--z-modal) m-auto flex h-fit max-h-[calc(100dvh-2.5rem)] w-[calc(100%-2rem)] flex-col gap-4 overflow-y-auto",
    "group/dialog rounded-xl border border-border bg-dialog p-5 text-dialog-foreground shadow-modal outline-none",
    "transition-[opacity,translate,scale] duration-(--duration-overlay) ease-overlay",
    "motion-reduce:transition-opacity motion-reduce:data-[starting-style]:translate-none motion-reduce:data-[starting-style]:scale-none motion-reduce:data-[ending-style]:translate-none motion-reduce:data-[ending-style]:scale-none",
    "data-[starting-style]:-translate-y-3 data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
    "data-[ending-style]:-translate-y-1.5 data-[ending-style]:scale-97 data-[ending-style]:opacity-0 data-[ending-style]:duration-(--duration-quick)",
);

export function DialogContent({
    className,
    children,
    hideClose = false,
    size = "md",
    backdropClassName,
    closeLabel,
    ...props
}: DialogContentProps) {
    const nested = useInsideOverlay();
    return (
        <DialogPortal>
            <BaseDialog.Backdrop forceRender={nested} className={cn(MODAL_BACKDROP_CLASS, backdropClassName)} />
            <BaseDialog.Popup
                data-slot="dialog-content"
                data-with-close={hideClose ? undefined : ""}
                className={cn(MODAL_POPUP_CLASS, SIZE_CLASS[size], className)}
                {...props}
            >
                <NestedOverlayScope>
                    {children}
                    {!hideClose && <OverlayCloseButton label={closeLabel} size="sm" />}
                </NestedOverlayScope>
            </BaseDialog.Popup>
        </DialogPortal>
    );
}
DialogContent.displayName = "DialogContent";

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="dialog-header"
            className={cn("flex flex-col gap-1.5 text-start group-data-[with-close]/dialog:pe-8", className)}
            {...props}
        />
    );
}
DialogHeader.displayName = "DialogHeader";

/**
 * Footer slot. While the body above it still has content scrolled out of view (`data-more-below` on the
 * body), it gains a top rule so the actions read as separate from — not the end of — the form. The rule
 * is a pseudo-element in the gap above, so toggling it never resizes the footer or the scrolling body.
 */
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn(
                "relative flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
                "before:pointer-events-none before:absolute before:inset-x-0 before:-top-2 before:h-px before:bg-border before:opacity-0",
                "[[data-slot=dialog-body][data-more-below]~&]:before:opacity-100",
                className,
            )}
            {...props}
        />
    );
}
DialogFooter.displayName = "DialogFooter";

export function DialogTitle({ className, ...props }: ComponentProps<typeof BaseDialog.Title>) {
    return (
        <BaseDialog.Title
            data-slot="dialog-title"
            className={cn("font-semibold text-foreground-heading text-heading", className)}
            {...props}
        />
    );
}
DialogTitle.displayName = "DialogTitle";

export function DialogDescription({ className, ...props }: ComponentProps<typeof BaseDialog.Description>) {
    return (
        <BaseDialog.Description
            data-slot="dialog-description"
            className={cn("text-body text-muted-foreground", className)}
            {...props}
        />
    );
}
DialogDescription.displayName = "DialogDescription";

/**
 * True while a scroll container still hides content below its viewport. Re-measures on scroll, on
 * resize, and when the subtree changes (fields appearing, async data landing).
 */
function useMoreBelow() {
    const [el, setEl] = useState<HTMLDivElement | null>(null);
    const [value, setValue] = useState(false);
    useEffect(() => {
        if (!el) return;
        const update = () => setValue(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
        update();
        el.addEventListener("scroll", update, { passive: true });
        const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
        resize?.observe(el);
        const mutation = new MutationObserver(update);
        mutation.observe(el, { childList: true, subtree: true });
        return () => {
            el.removeEventListener("scroll", update);
            resize?.disconnect();
            mutation.disconnect();
        };
    }, [el]);
    return [setEl, value] as const;
}

/**
 * Body slot — the part that scrolls when the dialog hits its viewport cap (header + footer stay put).
 * Bleeds into the popup's inline padding so the scrollbar sits at the edge. Pass `isLoading` to swap the contents for a `Skeleton` block while the dialog's data
 * loads — the header + footer keep rendering so the open animation doesn't visibly flash empty.
 * While content is scrolled out of view below, the body fades its bottom edge and the footer gains a rule.
 */
export function DialogBody({ className, isLoading, children, ...props }: ComponentProps<"div"> & { isLoading?: boolean }) {
    const [attachBody, moreBelow] = useMoreBelow();
    return (
        <div
            ref={attachBody}
            data-slot="dialog-body"
            data-more-below={moreBelow ? "" : undefined}
            className={cn(
                "-mx-5 -my-1 min-h-0 shrink overflow-y-auto px-5 py-1",
                "data-[more-below]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)]",
                className,
            )}
            {...props}
        >
            {isLoading ? (
                <div className="space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-32 w-full" />
                </div>
            ) : (
                (children as ReactNode)
            )}
        </div>
    );
}
DialogBody.displayName = "DialogBody";
