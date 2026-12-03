"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactElement, ReactNode, RefObject } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { useEnterAnimatedOpen, useFrozenWhileClosing } from "#/templates/bazaar/lib/overlay";

import { iconButtonClasses } from "./styles";

/**
 * A centred modal dialog on Base UI Dialog (focus trap, scroll lock, Esc, return focus). Use it for
 * desktop-first flows (write a review, zoomed gallery, confirmations); phones usually want
 * `Sheet side="bottom"`. Controlled or uncontrolled with a `trigger`.
 *
 * Motion is `motion-dialog` / `motion-backdrop` (styles.css). A root that mounts already open still
 * animates in, and the title, body and footer stay frozen while it animates out, so a caller may clear
 * the state it was opened for in the same render it closes.
 */
export function Dialog({
    open,
    defaultOpen,
    onOpenChange,
    onOpenChangeComplete,
    trigger,
    title,
    description,
    footer,
    size = "md",
    children,
    className,
    initialFocus,
    finalFocus,
}: {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Fires after the enter / exit animation settles (`useOverlay` releases its payload on `false`). */
    onOpenChangeComplete?: (open: boolean) => void;
    trigger?: ReactElement;
    title: ReactNode;
    description?: ReactNode;
    footer?: ReactNode;
    /** Max width: sm 24rem, md 32rem, lg 48rem, xl 64rem. */
    size?: "sm" | "md" | "lg" | "xl";
    children: ReactNode;
    className?: string;
    /** What receives focus on open (default: the first tabbable, i.e. the close button). Point it at the safe or primary action. */
    initialFocus?: RefObject<HTMLElement | null> | (() => HTMLElement | null);
    /** Where focus goes on close when the opener is gone (default: back to the opener). */
    finalFocus?: RefObject<HTMLElement | null> | (() => HTMLElement | null);
}) {
    const t = useTranslations("bazaar.common");
    const width = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl", xl: "max-w-5xl" }[size];
    const shownOpen = useEnterAnimatedOpen(open);
    const content = useFrozenWhileClosing({ title, description, footer, children }, shownOpen !== false);
    return (
        <BaseDialog.Root
            open={shownOpen}
            defaultOpen={defaultOpen}
            onOpenChange={(next) => onOpenChange?.(next)}
            onOpenChangeComplete={onOpenChangeComplete}
        >
            {trigger ? <BaseDialog.Trigger render={trigger} /> : null}
            <BaseDialog.Portal>
                <BaseDialog.Backdrop className="fixed inset-0 z-overlay bg-scrim motion-backdrop" />
                <BaseDialog.Popup
                    initialFocus={initialFocus}
                    finalFocus={finalFocus}
                    className={cn(
                        "fixed inset-0 z-overlay m-auto flex h-fit max-h-[min(90dvh,48rem)] w-[calc(100vw-2rem)] flex-col rounded-banner bg-surface text-foreground shadow-popover outline-none motion-dialog",
                        width,
                        className,
                    )}
                >
                    <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-divider px-5 py-3">
                        <div className="min-w-0 flex-1">
                            <BaseDialog.Title className="truncate text-title-sm font-bold">{content.title}</BaseDialog.Title>
                            {content.description ? (
                                <BaseDialog.Description className="mt-0.5 text-body-sm text-muted-foreground">
                                    {content.description}
                                </BaseDialog.Description>
                            ) : null}
                        </div>
                        <BaseDialog.Close aria-label={t("close")} className={iconButtonClasses({ size: "md" })}>
                            <X aria-hidden="true" className="size-5" />
                        </BaseDialog.Close>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{content.children}</div>
                    {content.footer ? (
                        <div className="flex shrink-0 justify-end gap-2 border-t border-divider px-5 py-3">{content.footer}</div>
                    ) : null}
                </BaseDialog.Popup>
            </BaseDialog.Portal>
        </BaseDialog.Root>
    );
}
