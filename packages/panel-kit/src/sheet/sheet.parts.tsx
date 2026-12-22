"use client";

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { type ComponentProps, createContext, type CSSProperties, type ReactNode, useContext } from "react";

import { cn } from "../lib/cn";
import { useEnterAnimatedOpen } from "../lib/motion";
import { NestedOverlayScope, OverlayCloseButton, useFrozenChildren, useInsideOverlay } from "../lib/overlay";
import { Skeleton } from "../skeleton";

import { SHEET_SIZE_WIDTH, type SheetSide, type SheetSize, sheetContent } from "./sheet.variants";

/** Whether the surrounding `SheetContent` draws its corner ×. True outside a sheet, where nothing needs one. */
const SheetCloseContext = createContext(true);

/**
 * The corner × for content whose shell turned the built-in one off (`withCloseButton: false`); nothing
 * when the shell already draws it. A sheet covers a phone's whole screen, with no backdrop to tap and no
 * Esc key, so every state of its content must show a way out. `SheetFrame` and `SheetLoading` include
 * this; add it to a loading or error state drawn before the content's own header.
 */
export function SheetCloseFallback() {
    return useContext(SheetCloseContext) ? null : <OverlayCloseButton size="md" />;
}

/** Logical sides — `start`/`end` flip automatically under RTL. `right` / `left` are kept as backwards-compat aliases. */
export type SheetSideInput = SheetSide | "left" | "right";

function normaliseSide(side: SheetSideInput): SheetSide {
    if (side === "left") return "start";
    if (side === "right") return "end";
    return side;
}

/**
 * Root of a sheet. Controlled roots freeze their children while closing (see `useFrozenChildren`), so a
 * parent that clears the selected record in the same render it closes the sheet still gets a clean
 * slide-out instead of an empty panel, and a root that mounts already open still slides in (see
 * `useEnterAnimatedOpen`).
 */
export function SheetRoot({ children, ...props }: ComponentProps<typeof SheetPrimitive.Root>) {
    const open = useEnterAnimatedOpen(props.open);
    const frozen = useFrozenChildren(open, children);
    return (
        <SheetPrimitive.Root data-slot="sheet" {...props} open={open}>
            {frozen}
        </SheetPrimitive.Root>
    );
}
SheetRoot.displayName = "SheetRoot";

export function SheetTrigger(props: ComponentProps<typeof SheetPrimitive.Trigger>) {
    return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}
SheetTrigger.displayName = "SheetTrigger";

export function SheetClose(props: ComponentProps<typeof SheetPrimitive.Close>) {
    return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}
SheetClose.displayName = "SheetClose";

export interface SheetContentProps extends Omit<ComponentProps<typeof SheetPrimitive.Popup>, "className" | "style"> {
    /** Restricted to plain strings — Base UI's callable className form is not supported here because `tv()` slots expect a string. */
    className?: string;
    /** Inline style for the popup. Stack hosts pass `--sheet-peek` here. */
    style?: CSSProperties;
    /** Docked edge. Defaults to `end` (inline-end; the left edge under RTL). */
    side?: SheetSideInput;
    /** Width preset for `start` / `end` sheets. Defaults to `lg` (28rem). Ignored when `width` is set. */
    size?: SheetSize;
    /** Custom max inline size (any CSS length) when no preset fits. */
    width?: string;
    /** Extra classes for the backdrop (scrim) element. */
    backdropClassName?: string;
    /**
     * Stacking offset for sibling sheets that open on top of each other (a sheet stack). Added to the
     * overlay z-layer so a deeper layer always paints above a shallower one, regardless of which
     * host mounted its portal first. Leave unset for a standalone sheet.
     */
    stackIndex?: number;
    /** Render the built-in close button (top-end). Defaults to `true`; turn it off only when the content's own header has one. */
    withCloseButton?: boolean;
    /** Backwards-compat alias for `withCloseButton={false}`. */
    hideCloseButton?: boolean;
    /** Overrides the localized close-button label. */
    closeLabel?: string;
}

/**
 * Edge-anchored sheet built on Base UI's Dialog primitive. Dialog (not Drawer) means there is no
 * swipe / pointer-drag dismissal — the sheet only closes via the Esc key, the backdrop click, or
 * an explicit close action. The render surface is a `Viewport > Popup` pair so the popup can
 * anchor against a real CSS scroll context, which keeps sticky descendants inside the sheet
 * working correctly.
 *
 * The scrim is a flat, mellow `bg-overlay` (no blur — the sheet is a workspace column, the page behind
 * should stay legible). The subtree is marked as "inside an overlay" so a dialog opened from within
 * still renders its own backdrop.
 */
export function SheetContent({
    className,
    style,
    side = "end",
    size = "md",
    width,
    backdropClassName,
    stackIndex,
    withCloseButton = true,
    hideCloseButton,
    closeLabel,
    children,
    ...props
}: SheetContentProps) {
    const resolvedSide = normaliseSide(side);
    const showClose = withCloseButton && hideCloseButton !== true;
    const nested = useInsideOverlay();
    const layerStyle: CSSProperties | undefined =
        stackIndex === undefined ? undefined : { zIndex: `calc(var(--z-overlay) + ${stackIndex})` };
    const popupStyle = { "--sheet-width": width ?? SHEET_SIZE_WIDTH[size], ...style } as CSSProperties;
    return (
        <SheetPrimitive.Portal>
            <SheetPrimitive.Backdrop
                forceRender={nested}
                style={layerStyle}
                className={cn(
                    "fixed inset-0 z-(--z-overlay) bg-overlay",
                    "transition-opacity duration-(--duration-overlay) ease-overlay data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
                    "data-[ending-style]:duration-(--duration-quick) data-[ending-style]:ease-out",
                    backdropClassName,
                )}
            />
            <SheetPrimitive.Viewport className="fixed inset-0 z-(--z-overlay)" style={layerStyle}>
                <SheetPrimitive.Popup
                    data-slot="sheet-content"
                    data-with-close={showClose ? "" : undefined}
                    className={sheetContent({ side: resolvedSide, class: className })}
                    style={popupStyle}
                    {...props}
                >
                    <NestedOverlayScope>
                        <SheetCloseContext.Provider value={showClose}>{children}</SheetCloseContext.Provider>
                        {showClose && <OverlayCloseButton label={closeLabel} size="md" />}
                    </NestedOverlayScope>
                </SheetPrimitive.Popup>
            </SheetPrimitive.Viewport>
        </SheetPrimitive.Portal>
    );
}
SheetContent.displayName = "SheetContent";

/**
 * Header slot. A single-column grid with a reserved inline-end gutter whenever the sheet shows its
 * corner close button, so a long title wraps before it can run under the ×.
 */
export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="sheet-header"
            className={cn(
                "grid min-h-12 grid-cols-[minmax(0,1fr)] content-center gap-0.5 border-border border-b px-4 py-3 text-start group-data-[with-close]/sheet:pe-12",
                className,
            )}
            {...props}
        />
    );
}
SheetHeader.displayName = "SheetHeader";

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="sheet-footer"
            className={cn("mt-auto flex flex-col gap-2 border-border border-t px-4 py-3 sm:flex-row sm:justify-end", className)}
            {...props}
        />
    );
}
SheetFooter.displayName = "SheetFooter";

export function SheetTitle({ className, ...props }: ComponentProps<typeof SheetPrimitive.Title>) {
    return (
        <SheetPrimitive.Title
            data-slot="sheet-title"
            className={cn("font-semibold text-body text-foreground", className)}
            {...props}
        />
    );
}
SheetTitle.displayName = "SheetTitle";

export function SheetDescription({ className, ...props }: ComponentProps<typeof SheetPrimitive.Description>) {
    return (
        <SheetPrimitive.Description
            data-slot="sheet-description"
            className={cn("text-meta text-muted-foreground", className)}
            {...props}
        />
    );
}
SheetDescription.displayName = "SheetDescription";

/**
 * Body slot. Pass `isLoading` to render a `Skeleton` block while the sheet's data is still
 * loading — the header + footer keep rendering so the slide-in animation doesn't visibly flash
 * empty content.
 */
export function SheetBody({ className, isLoading, children, ...props }: ComponentProps<"div"> & { isLoading?: boolean }) {
    return (
        <div data-slot="sheet-body" className={cn("min-h-0 flex-1 overflow-auto p-4", className)} {...props}>
            {isLoading ? (
                <div className="space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-32 w-full" />
                </div>
            ) : (
                (children as ReactNode)
            )}
        </div>
    );
}
SheetBody.displayName = "SheetBody";
