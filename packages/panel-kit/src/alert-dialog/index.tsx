"use client";

import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { type ComponentProps, type ReactNode, useState } from "react";

import { Button } from "../button";
import { MODAL_BACKDROP_CLASS, MODAL_POPUP_CLASS } from "../dialog/dialog.parts";
import { cn } from "../lib/cn";
import { useEnterAnimatedOpen } from "../lib/motion";
import { NestedOverlayScope, useFrozenChildren, useInsideOverlay } from "../lib/overlay";

/**
 * Root passthrough for the compound `AlertDialog` shape (`<AlertDialog open><Content>…</Content></AlertDialog>`).
 * Re-exported as `AlertDialog` below for backwards-compat with the existing flat-API call sites.
 * Like `DialogRoot` it freezes children while closing and always plays its enter animation.
 */
export function AlertDialogRoot({ children, ...props }: ComponentProps<typeof BaseAlertDialog.Root>) {
    const open = useEnterAnimatedOpen(props.open);
    const frozen = useFrozenChildren(open, children);
    return (
        <BaseAlertDialog.Root data-slot="alert-dialog-root" {...props} open={open}>
            {frozen}
        </BaseAlertDialog.Root>
    );
}
AlertDialogRoot.displayName = "AlertDialogRoot";

/**
 * Backwards-compat alias for {@link AlertDialogRoot}. Existing views use
 * `<AlertDialog open onOpenChange>…</AlertDialog>` as the root; that shape continues to work.
 * For the convenience confirm-pattern wrapper see {@link ConfirmDialog} below.
 */
export const AlertDialog = AlertDialogRoot;

export function AlertDialogTrigger(props: ComponentProps<typeof BaseAlertDialog.Trigger>) {
    return <BaseAlertDialog.Trigger data-slot="alert-dialog-trigger" {...props} />;
}
AlertDialogTrigger.displayName = "AlertDialogTrigger";

export function AlertDialogPortal(props: ComponentProps<typeof BaseAlertDialog.Portal>) {
    return <BaseAlertDialog.Portal {...props} />;
}
AlertDialogPortal.displayName = "AlertDialogPortal";

/**
 * Confirm-dialog content. Differs from `Dialog` only in semantics — Base UI marks it as
 * `role="alertdialog"` with no dismiss-on-outside-click, so destructive actions cannot be
 * cancelled by mis-clicking the backdrop.
 */
export function AlertDialogContent({
    className,
    children,
    backdropClassName,
    ...props
}: ComponentProps<typeof BaseAlertDialog.Popup> & { backdropClassName?: string }) {
    const nested = useInsideOverlay();
    return (
        <AlertDialogPortal>
            <BaseAlertDialog.Backdrop forceRender={nested} className={cn(MODAL_BACKDROP_CLASS, backdropClassName)} />
            <BaseAlertDialog.Popup
                data-slot="alert-dialog-content"
                className={cn(MODAL_POPUP_CLASS, "max-w-md", className)}
                {...props}
            >
                <NestedOverlayScope>{children}</NestedOverlayScope>
            </BaseAlertDialog.Popup>
        </AlertDialogPortal>
    );
}
AlertDialogContent.displayName = "AlertDialogContent";

export function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="alert-dialog-header" className={cn("flex flex-col gap-1.5 text-start", className)} {...props} />;
}
AlertDialogHeader.displayName = "AlertDialogHeader";

export function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-footer"
            className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
            {...props}
        />
    );
}
AlertDialogFooter.displayName = "AlertDialogFooter";

export function AlertDialogTitle({ className, ...props }: ComponentProps<typeof BaseAlertDialog.Title>) {
    return (
        <BaseAlertDialog.Title
            data-slot="alert-dialog-title"
            className={cn("font-semibold text-foreground-heading text-heading", className)}
            {...props}
        />
    );
}
AlertDialogTitle.displayName = "AlertDialogTitle";

export function AlertDialogDescription({ className, ...props }: ComponentProps<typeof BaseAlertDialog.Description>) {
    return (
        <BaseAlertDialog.Description
            data-slot="alert-dialog-description"
            className={cn("text-body text-muted-foreground", className)}
            {...props}
        />
    );
}
AlertDialogDescription.displayName = "AlertDialogDescription";

export function AlertDialogClose(props: ComponentProps<typeof BaseAlertDialog.Close>) {
    return <BaseAlertDialog.Close data-slot="alert-dialog-close" {...props} />;
}
AlertDialogClose.displayName = "AlertDialogClose";

export interface ConfirmDialogProps {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    trigger?: ReactNode;
    title: ReactNode;
    description?: ReactNode;
    /** Confirm-button label. Required — alert dialogs always have at least one action. */
    confirmLabel: ReactNode;
    /** Cancel-button label. Renders an outline button beside the confirm action. */
    cancelLabel?: ReactNode;
    /**
     * Tone for the confirm button: `default` (primary), `danger` for destructive actions, `warning`,
     * or `neutral` (secondary surface) for confirmations that aren't a call to action.
     */
    tone?: "default" | "danger" | "warning" | "neutral";
    /** External pending flag (e.g. `mutation.isPending`). Locks the dialog like an async `onConfirm`. */
    isConfirming?: boolean;
    /**
     * Confirm handler. Return a promise to make the dialog async: it stays open with a loading confirm
     * button and locks (no Cancel, no Esc) until the promise settles, closes on resolve, and stays open
     * on reject so the caller can surface the error.
     */
    onConfirm: () => void | Promise<unknown>;
    onCancel?: () => void;
}

function confirmButtonProps(tone: NonNullable<ConfirmDialogProps["tone"]>) {
    if (tone === "danger") return { variant: "primary" as const, tone: "danger" as const };
    if (tone === "warning") return { variant: "primary" as const, tone: "warning" as const };
    if (tone === "neutral") return { variant: "secondary" as const };
    return { variant: "primary" as const };
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
    return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/**
 * Convenience wrapper for the 90% alert case — confirm a destructive or important action. Reach
 * for the compound subparts ({@link AlertDialogRoot} / {@link AlertDialogContent} / …) when you
 * need richer body content (forms, lists) than a single description string can carry.
 *
 * Pending state comes from either `isConfirming` or an async `onConfirm`. While pending the dialog
 * is locked: the confirm button shows a spinner, Cancel is disabled and Esc can't dismiss it, so an
 * operator can't walk away from a half-finished destructive request. Like every alert dialog it never
 * closes on an outside click.
 *
 * Named `ConfirmDialog` so it doesn't collide with the existing `AlertDialog` root passthrough.
 *
 * ```tsx
 * <ConfirmDialog
 *   open={confirmOpen}
 *   onOpenChange={setConfirmOpen}
 *   title={t("orders.cancelTitle")}
 *   description={t("orders.cancelBody")}
 *   confirmLabel={t("orders.confirmCancel")}
 *   cancelLabel={t("common.keepEditing")}
 *   tone="danger"
 *   onConfirm={() => cancel.mutateAsync(orderId)}
 * />
 * ```
 */
export function ConfirmDialog({
    open,
    defaultOpen,
    onOpenChange,
    trigger,
    title,
    description,
    confirmLabel,
    cancelLabel,
    tone = "default",
    isConfirming,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    const [innerOpen, setInnerOpen] = useState(defaultOpen ?? false);
    const [pending, setPending] = useState(false);
    const isOpen = open ?? innerOpen;
    const locked = pending || isConfirming === true;

    const setOpen = (next: boolean) => {
        if (open === undefined) setInnerOpen(next);
        onOpenChange?.(next);
    };

    const confirm = () => {
        const result = onConfirm();
        if (!isThenable(result)) return;
        setPending(true);
        result.then(
            () => {
                setPending(false);
                setOpen(false);
            },
            () => setPending(false),
        );
    };

    return (
        <AlertDialogRoot
            open={isOpen}
            onOpenChange={(next, details) => {
                /** A confirm in flight can't be abandoned — Esc / close presses are swallowed until it settles. */
                if (!next && locked) {
                    details.cancel();
                    return;
                }
                setOpen(next);
            }}
        >
            {trigger !== undefined && <AlertDialogTrigger render={trigger as never} />}
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    {description !== undefined && <AlertDialogDescription>{description}</AlertDialogDescription>}
                </AlertDialogHeader>
                <AlertDialogFooter>
                    {cancelLabel !== undefined && (
                        <AlertDialogClose
                            disabled={locked}
                            render={(props) => (
                                <Button
                                    {...props}
                                    type="button"
                                    variant="outline"
                                    disabled={locked}
                                    onClick={(event) => {
                                        onCancel?.();
                                        props.onClick?.(event);
                                    }}
                                >
                                    {cancelLabel}
                                </Button>
                            )}
                        />
                    )}
                    <Button {...confirmButtonProps(tone)} type="button" isLoading={locked} onClick={confirm}>
                        {confirmLabel}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialogRoot>
    );
}
ConfirmDialog.displayName = "ConfirmDialog";
