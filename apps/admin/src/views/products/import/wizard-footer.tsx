"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "#/lib/utils";

const FooterSlotContext = createContext<HTMLElement | null>(null);

/**
 * Owns the wizard's action bar: a full-width strip docked to the bottom edge of the page's scroll
 * container (`<main>`), mirroring the top bar. It is `sticky` and in normal flow, so it reserves its
 * own height — the last row of a step always scrolls clear of it — and it lives inside `<main>`, so it
 * spans the content column and never slides under the sidebar. The negative margins cancel `<main>`'s
 * `p-6` so the bar meets the column's inline and bottom edges; `-bottom-6` does the same for the
 * sticky inset, which Chrome measures from the padding edge. On a screen wider than the content
 * column, `bleed-band` paints its surface and top rule on across the canvas to `<main>`'s edges, so
 * it still reads as one strip while its buttons stay in the column.
 *
 * It stays mounted for the whole wizard (hidden on the steps without actions), so moving from
 * mapping to review swaps only its contents; the strip itself never moves.
 */
export function WizardFooterHost({
    open,
    ariaLabel,
    children,
}: {
    open: boolean;
    ariaLabel: string;
    children: ReactNode;
}): React.JSX.Element {
    const [slot, setSlot] = useState<HTMLDivElement | null>(null);
    return (
        <FooterSlotContext.Provider value={slot}>
            {children}
            <section
                data-wizard-bar
                aria-label={ariaLabel}
                hidden={!open}
                className="bleed-band sticky -bottom-6 z-(--z-sticky) -mx-6 -mb-6 mt-auto border-t backdrop-blur [--bleed-band-rule:var(--color-border)] [--bleed-band:color-mix(in_oklab,var(--color-card)_95%,transparent)] dark:[--bleed-band:color-mix(in_oklab,var(--color-background)_90%,transparent)]"
            >
                <div ref={setSlot} className="flex min-h-15 items-center px-6 py-3" />
            </section>
        </FooterSlotContext.Provider>
    );
}

export interface WizardFooterProps {
    /** One short line at the start of the bar: what the primary will do, or what is in the way. */
    status: ReactNode;
    /** `danger` colours the status line for errors. */
    tone?: "default" | "danger";
    back: ReactNode;
    primary: ReactNode;
}

/**
 * A step's contents for the shared action bar, portalled into {@link WizardFooterHost}. Status at
 * the start, Back + primary at the end. The status never wraps (it truncates, full text on hover),
 * so the bar keeps one height; on phones it takes its own row above full-width buttons.
 */
export function WizardFooter({ status, tone = "default", back, primary }: WizardFooterProps): React.JSX.Element | null {
    const slot = useContext(FooterSlotContext);
    if (slot === null) return null;
    return createPortal(
        <div className="flex w-full flex-wrap items-center gap-x-6 gap-y-2.5">
            <p
                aria-live="polite"
                title={typeof status === "string" ? status : undefined}
                className={cn(
                    "min-w-0 flex-1 truncate text-ui leading-5 max-sm:basis-full",
                    tone === "danger" ? "text-danger" : "text-muted-foreground",
                )}
            >
                {status}
            </p>
            <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:[&>*:last-child]:flex-1">
                {back}
                {primary}
            </div>
        </div>,
        slot,
    );
}
