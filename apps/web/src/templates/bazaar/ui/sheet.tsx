"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { directionFor, type Locale } from "@calibra/shared/i18n";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ComponentType, ReactElement, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { useEnterAnimatedOpen, useFrozenWhileClosing } from "#/templates/bazaar/lib/overlay";

import { iconButtonClasses } from "./styles";

export type SheetSide = "bottom" | "end" | "full";

export interface SheetProps {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Fires after the enter / exit animation settles (`useOverlay` releases its payload on `false`). */
    onOpenChangeComplete?: (open: boolean) => void;
    /** An element that opens the sheet (rendered through Base UI's `render`, so it keeps its own markup). */
    trigger?: ReactElement;
    /** Visible heading and accessible name. */
    title: ReactNode;
    /** Keeps the title for screen readers only (a custom header renders its own). */
    hideTitle?: boolean;
    description?: ReactNode;
    /**
     * `bottom`: a swipe-to-dismiss bottom sheet on phones (drag handle), a centred dialog from `md`.
     * `end`: a full-height panel from the inline end (swipe toward the end to dismiss).
     * `full`: a full-screen layer (search overlay, mobile filters) without swipe.
     */
    side?: SheetSide;
    /** Sticky footer (actions), safe-area padded. */
    footer?: ReactNode;
    /** Extra content in the header row, before the close button. */
    headerEnd?: ReactNode;
    children: ReactNode;
    className?: string;
    bodyClassName?: string;
}

function Header({
    title,
    hideTitle,
    description,
    headerEnd,
    Title,
    Description,
    Close,
}: {
    title: ReactNode;
    hideTitle?: boolean;
    description?: ReactNode;
    headerEnd?: ReactNode;
    Title: ComponentType<{ className?: string; children?: ReactNode }>;
    Description: ComponentType<{ className?: string; children?: ReactNode }>;
    Close: ComponentType<{ className?: string; children?: ReactNode; "aria-label"?: string }>;
}) {
    const t = useTranslations("bazaar.common");
    return (
        <div className={cn("flex shrink-0 items-center gap-2 px-4", hideTitle ? "sr-only" : "min-h-14 border-b border-divider")}>
            <div className="min-w-0 flex-1">
                <Title className="truncate text-title-sm font-bold text-foreground">{title}</Title>
                {description ? <Description className="text-body-sm text-muted-foreground">{description}</Description> : null}
            </div>
            {headerEnd}
            <Close aria-label={t("close")} className={iconButtonClasses({ size: "md" })}>
                <X aria-hidden="true" className="size-5" />
            </Close>
        </div>
    );
}

function Footer({ footer }: { footer?: ReactNode }) {
    if (!footer) return null;
    return (
        <div className="shrink-0 border-t border-divider bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-bar">
            {footer}
        </div>
    );
}

/**
 * The bazaar sheet, on Base UI: a **Drawer** for `bottom` and `end` (swipe-to-dismiss, focus trap,
 * scroll lock, Esc, return focus) and a **Dialog** for `full`. Controlled (`open` + `onOpenChange`)
 * or uncontrolled with a `trigger`. RTL-aware: `end` slides from the left in Persian.
 *
 * Motion comes from styles.css (`motion-sheet-bottom` / `motion-sheet-end` / `motion-layer` plus the
 * matching backdrop): a spring slide on phones, a dialog-style scale + fade where `bottom` turns into a
 * centred dialog (`md`). A sheet that mounts already open still animates in, and its header, body and
 * footer stay frozen while it animates out, so callers may clear the state it was opened for in the
 * same render they close it.
 *
 * ```tsx
 * <Sheet open={open} onOpenChange={setOpen} title={t("sort")} footer={<Button block>…</Button>}>
 *     …
 * </Sheet>
 * ```
 */
export function Sheet({
    open,
    defaultOpen,
    onOpenChange,
    onOpenChangeComplete,
    trigger,
    title,
    hideTitle,
    description,
    side = "bottom",
    footer,
    headerEnd,
    children,
    className,
    bodyClassName,
}: SheetProps) {
    const locale = useLocale();
    const handleChange = (next: boolean) => onOpenChange?.(next);
    const shownOpen = useEnterAnimatedOpen(open);
    const content = useFrozenWhileClosing({ title, description, footer, headerEnd, children }, shownOpen !== false);
    const header = (Parts: Pick<Parameters<typeof Header>[0], "Title" | "Description" | "Close">) => (
        <Header
            title={content.title}
            hideTitle={hideTitle}
            description={content.description}
            headerEnd={content.headerEnd}
            {...Parts}
        />
    );
    const body = (
        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4", bodyClassName)}>{content.children}</div>
    );

    if (side === "full") {
        return (
            <Dialog.Root
                open={shownOpen}
                defaultOpen={defaultOpen}
                onOpenChange={handleChange}
                onOpenChangeComplete={onOpenChangeComplete}
            >
                {trigger ? <Dialog.Trigger render={trigger} /> : null}
                <Dialog.Portal>
                    <Dialog.Popup
                        className={cn("fixed inset-0 z-overlay flex flex-col bg-surface outline-none motion-layer", className)}
                    >
                        {header({ Title: Dialog.Title, Description: Dialog.Description, Close: Dialog.Close })}
                        {body}
                        <Footer footer={content.footer} />
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        );
    }

    const isEnd = side === "end";
    /** The inline end is the left edge in RTL, so the dismiss swipe flips with the page direction. */
    const rtl = directionFor(locale as Locale) === "rtl";
    return (
        <Drawer.Root
            open={shownOpen}
            defaultOpen={defaultOpen}
            onOpenChange={handleChange}
            onOpenChangeComplete={onOpenChangeComplete}
            swipeDirection={isEnd ? (rtl ? "left" : "right") : "down"}
        >
            {trigger ? <Drawer.Trigger render={trigger} /> : null}
            <Drawer.Portal>
                <Drawer.Backdrop className="fixed inset-0 z-overlay bg-scrim motion-backdrop-sheet" />
                <Drawer.Viewport
                    className={cn(
                        "fixed inset-0 z-overlay flex",
                        isEnd ? "items-stretch justify-end" : "items-end justify-center md:items-center md:p-6",
                    )}
                >
                    <Drawer.Popup
                        className={cn(
                            "flex flex-col bg-surface text-foreground shadow-popover outline-none",
                            isEnd
                                ? "h-full w-[min(26rem,calc(100vw-2.5rem))] motion-sheet-end"
                                : "max-h-[88dvh] w-full rounded-t-sheet motion-sheet-bottom md:max-h-[80dvh] md:max-w-lg md:rounded-sheet",
                            className,
                        )}
                    >
                        {!isEnd ? (
                            <div
                                aria-hidden="true"
                                className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-pill bg-border-strong md:hidden"
                            />
                        ) : null}
                        <Drawer.Content className="flex min-h-0 flex-1 flex-col">
                            {header({ Title: Drawer.Title, Description: Drawer.Description, Close: Drawer.Close })}
                            {body}
                            <Footer footer={content.footer} />
                        </Drawer.Content>
                    </Drawer.Popup>
                </Drawer.Viewport>
            </Drawer.Portal>
        </Drawer.Root>
    );
}
