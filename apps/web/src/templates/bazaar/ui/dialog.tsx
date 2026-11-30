"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactElement, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { iconButtonClasses } from "./styles";

/**
 * A centred modal dialog on Base UI Dialog (focus trap, scroll lock, Esc, return focus). Use it for
 * desktop-first flows (write a review, zoomed gallery, confirmations); phones usually want
 * `Sheet side="bottom"`. Controlled or uncontrolled with a `trigger`.
 */
export function Dialog({
    open,
    defaultOpen,
    onOpenChange,
    trigger,
    title,
    description,
    footer,
    size = "md",
    children,
    className,
}: {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    trigger?: ReactElement;
    title: ReactNode;
    description?: ReactNode;
    footer?: ReactNode;
    /** Max width: sm 24rem, md 32rem, lg 48rem, xl 64rem. */
    size?: "sm" | "md" | "lg" | "xl";
    children: ReactNode;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const width = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl", xl: "max-w-5xl" }[size];
    return (
        <BaseDialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={(next) => onOpenChange?.(next)}>
            {trigger ? <BaseDialog.Trigger render={trigger} /> : null}
            <BaseDialog.Portal>
                <BaseDialog.Backdrop className="fixed inset-0 z-overlay bg-scrim transition-opacity duration-250 data-starting-style:opacity-0 data-ending-style:opacity-0" />
                <BaseDialog.Popup
                    className={cn(
                        "fixed start-1/2 top-1/2 z-overlay flex max-h-[min(90dvh,48rem)] w-[calc(100vw-2rem)] -translate-y-1/2 flex-col rounded-banner bg-surface text-foreground shadow-popover outline-none ltr:-translate-x-1/2 rtl:translate-x-1/2",
                        "transition-[opacity,scale] duration-250 ease-(--ease-out-expo) data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
                        width,
                        className,
                    )}
                >
                    <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-divider px-4">
                        <div className="min-w-0 flex-1">
                            <BaseDialog.Title className="truncate text-title-sm font-bold">{title}</BaseDialog.Title>
                            {description ? (
                                <BaseDialog.Description className="text-body-sm text-muted-foreground">
                                    {description}
                                </BaseDialog.Description>
                            ) : null}
                        </div>
                        <BaseDialog.Close aria-label={t("close")} className={iconButtonClasses({ size: "md" })}>
                            <X aria-hidden="true" className="size-5" />
                        </BaseDialog.Close>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
                    {footer ? (
                        <div className="flex shrink-0 justify-end gap-2 border-t border-divider px-4 py-3">{footer}</div>
                    ) : null}
                </BaseDialog.Popup>
            </BaseDialog.Portal>
        </BaseDialog.Root>
    );
}
