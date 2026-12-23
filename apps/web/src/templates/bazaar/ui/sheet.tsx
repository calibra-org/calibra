"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { directionFor, type Locale } from "@raayti/shared/i18n";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentType, type ReactElement, type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { useEnterAnimatedOpen, useFrozenWhileClosing } from "#/templates/bazaar/lib/overlay";
import { useMediaQuery } from "#/templates/bazaar/lib/use-media-query";

import { ScrollArea } from "./scroll-area";
import { iconButtonClasses } from "./styles";

export type SheetSide = "bottom" | "end" | "full" | "screen";

/**
 * How wide a `bottom` sheet is once it becomes a centred dialog (from `md`): `md` 32rem for pickers
 * and confirmations, `lg` 42rem with roomier 24px gutters for forms (the address editor).
 */
export type SheetSize = "md" | "lg";

/** A bottom sheet's detent: half the screen or (nearly) all of it. */
export type SheetDetent = "half" | "full";

/** Base UI snap points for the detents: half the viewport, and 1 (the popup's full height). */
const DETENT_POINTS: Record<SheetDetent, number> = { half: 0.5, full: 1 };
const SNAP_POINTS = [DETENT_POINTS.half, DETENT_POINTS.full];

/** Where a `bottom` sheet stops being a phone sheet and becomes a centred dialog (Tailwind `md`). */
const DIALOG_QUERY = "(min-width: 48rem)";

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
     * `screen`: `full` on phones and the centred dialog of `bottom` from `md`, for a search box over a
     * long list, which needs the whole phone screen once the keyboard is up.
     */
    side?: SheetSide;
    /**
     * Detents for a `bottom` sheet on phones: it opens at this one (`half` or `full`) and the shopper
     * drags it between half and full height (velocity skips, a flick down from half dismisses). For
     * long content the shopper may want to see more or less of (filters, the address list). Ignored
     * from `md`, where the sheet is a centred dialog.
     */
    detent?: SheetDetent;
    /** Width and gutters of a `bottom` sheet as a centred dialog (from `md`). Ignored on phones. */
    size?: SheetSize;
    /**
     * Scroll the body in the template's `ScrollArea` (thin overlay thumb, no native scrollbar with
     * arrow buttons on desktop) instead of a plain `overflow-y-auto` box. `bodyClassName` then styles
     * the scrolled content.
     */
    scrollArea?: boolean;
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
    gutter,
    Title,
    Description,
    Close,
}: {
    title: ReactNode;
    gutter: string;
    hideTitle?: boolean;
    description?: ReactNode;
    headerEnd?: ReactNode;
    Title: ComponentType<{ className?: string; children?: ReactNode }>;
    Description: ComponentType<{ className?: string; children?: ReactNode }>;
    Close: ComponentType<{ className?: string; children?: ReactNode; "aria-label"?: string }>;
}) {
    const t = useTranslations("bazaar.common");
    return (
        <div
            className={cn("flex shrink-0 items-center gap-2", gutter, hideTitle ? "sr-only" : "min-h-14 border-b border-divider")}
        >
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

function Footer({ footer, roomy }: { footer?: ReactNode; roomy?: boolean }) {
    if (!footer) return null;
    return (
        <div
            className={cn(
                "shrink-0 border-t border-divider bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-bar",
                /** As a centred dialog (md+) the footer follows the popup's rounded corners, with the divider instead of a bar shadow. */
                "md:rounded-b-sheet md:shadow-none",
                roomy && "md:px-6 md:py-4",
            )}
        >
            {footer}
        </div>
    );
}

/** The part of the browser's `CloseWatcher` used here (Chromium only, so it may be missing). */
type CloseWatcherLike = { onclose: (() => void) | null; destroy: () => void };

/**
 * The phone's Back closes an open layer instead of leaving the page, where the browser offers
 * `CloseWatcher`. No history entry is added, so opening and closing never touch the router.
 */
function useBackCloses(active: boolean, close: () => void): void {
    const onBack = useEffectEvent(close);
    useEffect(() => {
        const Watcher = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
        if (!active || !Watcher) return;
        const watcher = new Watcher();
        watcher.onclose = () => onBack();
        return () => watcher.destroy();
    }, [active]);
}

/**
 * The bazaar sheet, on Base UI: a **Drawer** for `bottom` and `end` (swipe-to-dismiss, focus trap,
 * scroll lock, Esc, return focus) and a **Dialog** for `full`. Controlled (`open` + `onOpenChange`)
 * or uncontrolled with a `trigger`. RTL-aware: `end` slides from the left in Persian.
 *
 * Native feel on phones: a `bottom` / `end` sheet follows the finger 1:1 (Base UI writes the live
 * offset), and on release settles by position + velocity on the sheet spring: back open under the
 * threshold, dismissed past it or on a flick; dragging up past the top resists (rubber band). An
 * inner scroller hands off: scrolled to its top, a drag down moves the sheet; otherwise it scrolls
 * (`overscroll-behavior: contain`, so the page behind never moves). `detent` adds half / full snap
 * points; its scrim stays at full strength at the half detent instead of fading with the snap
 * offset (the page behind is still inert, so it must still look covered). Bottom sheets sit inside `Drawer.VirtualKeyboardProvider`, which keeps a focused field
 * above the on-screen keyboard; `full` layers end above it via `--keyboard-inset`.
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
    side: asked = "bottom",
    detent,
    size = "md",
    scrollArea = false,
    footer,
    headerEnd,
    children,
    className,
    bodyClassName,
}: SheetProps) {
    const locale = useLocale();
    const isDialog = useMediaQuery(DIALOG_QUERY);
    const side = asked === "screen" ? (isDialog ? "bottom" : "full") : asked;
    const handleChange = (next: boolean) => onOpenChange?.(next);
    const shownOpen = useEnterAnimatedOpen(open);
    const content = useFrozenWhileClosing({ title, description, footer, headerEnd, children }, shownOpen !== false);
    /** A `lg` dialog keeps the 16px phone gutters and widens them to 24px from `md`. */
    const roomy = side === "bottom" && size === "lg";
    const gutter = roomy ? "px-4 md:px-6" : "px-4";
    const header = (Parts: Pick<Parameters<typeof Header>[0], "Title" | "Description" | "Close">) => (
        <Header
            gutter={cn(gutter, roomy && "md:min-h-16 md:pe-4")}
            title={content.title}
            hideTitle={hideTitle}
            description={content.description}
            headerEnd={content.headerEnd}
            {...Parts}
        />
    );
    const body = scrollArea ? (
        <ScrollArea className="flex-1" contentClassName={cn(gutter, "py-4", roomy && "md:py-5", bodyClassName)}>
            {content.children}
        </ScrollArea>
    ) : (
        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain py-4", gutter, bodyClassName)}>
            {content.children}
        </div>
    );
    const detents = side === "bottom" && detent !== undefined && !isDialog;
    const [snapPoint, setSnapPoint] = useState<number | string | null>(detent ? DETENT_POINTS[detent] : null);
    /** Every opening starts at the caller's detent (adjusted while rendering, not in an effect). */
    const [wasOpen, setWasOpen] = useState(shownOpen);
    if (shownOpen !== wasOpen) {
        setWasOpen(shownOpen);
        if (shownOpen && detent) setSnapPoint(DETENT_POINTS[detent]);
    }

    useBackCloses(asked === "screen" && side === "full" && shownOpen === true, () => handleChange(false));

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
                        className={cn(
                            "fixed inset-0 z-overlay flex flex-col bg-surface px-safe pt-[env(safe-area-inset-top,0px)] pb-(--keyboard-inset) outline-none motion-layer",
                            className,
                        )}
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
            /**
             * The snap point is controlled for the sheet's whole life, even while detents are off:
             * `detents` flips after hydration (the dialog media query is only known on the client),
             * and toggling `snapPoint` between set and unset would switch Base UI's Drawer between
             * controlled and uncontrolled. Only `snapPoints` follows `detents`.
             */
            snapPoints={detents ? SNAP_POINTS : undefined}
            snapPoint={detents ? snapPoint : null}
            onSnapPointChange={setSnapPoint}
        >
            {trigger ? <Drawer.Trigger render={trigger} /> : null}
            <Drawer.VirtualKeyboardProvider>
                <Drawer.Portal>
                    <Drawer.Backdrop
                        className={cn("fixed inset-0 z-overlay bg-scrim", detents ? "motion-backdrop" : "motion-backdrop-sheet")}
                    />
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
                                    : cn(
                                          "w-full rounded-t-sheet px-safe motion-sheet-bottom md:rounded-sheet md:px-0",
                                          roomy ? "md:max-h-[min(88dvh,52rem)] md:max-w-2xl" : "md:max-h-[80dvh] md:max-w-lg",
                                          detents ? "sheet-detents" : "max-h-[88dvh]",
                                      ),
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
                                <Footer footer={content.footer} roomy={roomy} />
                            </Drawer.Content>
                        </Drawer.Popup>
                    </Drawer.Viewport>
                </Drawer.Portal>
            </Drawer.VirtualKeyboardProvider>
        </Drawer.Root>
    );
}
