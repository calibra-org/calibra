"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";

import { StickyActionBar } from "#/components/ui/sticky-action-bar";
import { cn } from "#/lib/utils";

const FooterSlotContext = createContext<HTMLElement | null>(null);

/**
 * Owns the wizard's one floating action bar. It stays mounted for the whole wizard (open only on
 * the steps that use it), so moving from mapping to review swaps the bar's contents in place
 * instead of unmounting one bar and sliding a new one in — and its position is measured once.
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
            <StickyActionBar open={open} ariaLabel={ariaLabel} className="gap-0 rounded-xl py-2 ps-4 pe-2">
                <div ref={setSlot} className="contents" />
            </StickyActionBar>
        </FooterSlotContext.Provider>
    );
}

export interface WizardFooterProps {
    /** Short status line at the start of the bar — always rendered so the buttons never move. */
    status: ReactNode;
    /** `danger` colours the status line for errors; on phones only errors are shown, as their own row. */
    tone?: "default" | "danger";
    back: ReactNode;
    primary: ReactNode;
}

/**
 * A step's contents for the shared action bar, portalled into {@link WizardFooterHost}. The status
 * slot has a fixed width on wide screens, so a longer message never pushes the buttons.
 */
export function WizardFooter({ status, tone = "default", back, primary }: WizardFooterProps): React.JSX.Element | null {
    const slot = useContext(FooterSlotContext);
    if (slot === null) return null;
    return createPortal(
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
            <p
                aria-live="polite"
                className={cn(
                    "min-w-0 text-sm sm:block sm:w-56 sm:truncate lg:w-72",
                    tone === "danger" ? "basis-full text-destructive sm:basis-auto" : "hidden text-muted-foreground",
                )}
            >
                {status}
            </p>
            <div className="flex items-center gap-2">
                {back}
                {primary}
            </div>
        </div>,
        slot,
    );
}
