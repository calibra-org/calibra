"use client";

import { Children, Fragment, isValidElement, type ReactNode } from "react";

import {
    SheetBody,
    SheetClose,
    SheetCloseFallback,
    SheetContent,
    type SheetContentProps,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetRoot,
    type SheetSideInput,
    SheetTitle,
    SheetTrigger,
} from "./sheet.parts";
import { SHEET_SIZE_WIDTH, type SheetSize } from "./sheet.variants";

/** Bundlers inline `process.env.NODE_ENV`; declared locally because panel-kit doesn't load Node types. */
declare const process: { env: { NODE_ENV?: string } };

export interface SheetProps {
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    trigger?: ReactNode;
    side?: SheetSideInput;
    title?: ReactNode;
    description?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    /** Body renders a skeleton while true; header + footer keep rendering. */
    isLoading?: boolean;
    /** Hide the built-in × close button — use when the body has its own cancel/apply bar. */
    hideCloseButton?: boolean;
    /** Forwarded to the underlying popup for custom width / styling. */
    contentClassName?: string;
    /** Width preset. Defaults to `lg` (28rem). */
    size?: SheetSize;
    /** Extra classes for the backdrop (scrim). */
    backdropClassName?: string;
}

/**
 * Whether `children` (looking through fragments) contains a `SheetContent` element. The convenience
 * `Sheet` already renders its own `SheetContent`; nesting a second one inside it mounts a second
 * portal + backdrop + popup, which reads as the sheet "opening twice". Checked by element type, dev only.
 */
function containsSheetContent(children: ReactNode): boolean {
    return Children.toArray(children).some((child) => {
        if (!isValidElement(child)) return false;
        if (child.type === SheetContent) return true;
        if (child.type === Fragment) return containsSheetContent((child.props as { children?: ReactNode }).children);
        return false;
    });
}

/**
 * Convenience wrapper for the 90% sheet case (slide-in column with title + body + footer). Compose
 * the compound subparts directly when you need a custom header layout or non-standard structure.
 *
 * Do NOT nest a `SheetContent` inside `<Sheet>` — this wrapper already renders one, so the nested one
 * becomes a second sheet stacked on the first. A dev-only `console.error` flags it.
 *
 * ```tsx
 * <Sheet
 *   open={open}
 *   onOpenChange={setOpen}
 *   side="end"
 *   title={t("orders.editOrder")}
 *   description={t("orders.editOrderSubtitle")}
 *   trigger={<Button>{t("orders.edit")}</Button>}
 *   footer={<Button variant="primary" onClick={save}>{t("common.save")}</Button>}
 *   isLoading={query.isPending}
 * >
 *   <OrderEditForm orderId={id} />
 * </Sheet>
 * ```
 */
export function Sheet({
    open,
    defaultOpen,
    onOpenChange,
    trigger,
    side = "end",
    title,
    description,
    children,
    footer,
    isLoading,
    hideCloseButton,
    contentClassName,
    size,
    backdropClassName,
}: SheetProps) {
    if (process.env.NODE_ENV !== "production" && containsSheetContent(children)) {
        console.error(
            "[panel-kit] <Sheet> already renders its own <SheetContent>. Nesting another one opens a second sheet on top of the first — use the compound <SheetRoot><SheetContent>…</SheetContent></SheetRoot> parts instead.",
        );
    }
    const hasHeader = title !== undefined || description !== undefined;
    return (
        <SheetRoot open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
            {trigger !== undefined && <SheetTrigger render={trigger as never} />}
            <SheetContent
                side={side}
                size={size}
                hideCloseButton={hideCloseButton}
                className={contentClassName}
                backdropClassName={backdropClassName}
            >
                {hasHeader && (
                    <SheetHeader>
                        {title !== undefined && <SheetTitle>{title}</SheetTitle>}
                        {description !== undefined && <SheetDescription>{description}</SheetDescription>}
                    </SheetHeader>
                )}
                <SheetBody isLoading={isLoading}>{children}</SheetBody>
                {footer !== undefined && <SheetFooter>{footer}</SheetFooter>}
            </SheetContent>
        </SheetRoot>
    );
}
Sheet.displayName = "Sheet";

export type { SheetContentProps, SheetSideInput, SheetSize };
export { SHEET_SIZE_WIDTH };
export {
    SheetBody,
    SheetClose,
    SheetCloseFallback,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetRoot,
    SheetTitle,
    SheetTrigger,
};
