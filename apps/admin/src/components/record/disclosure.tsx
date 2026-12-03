"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ChevronDown } from "#/icons";
import { cn } from "#/lib/utils";

import { REVEAL_EVENT } from "./record-form";

export interface DisclosureProps {
    /** The row's label («جزئیات بیشتر», «تنظیمات بیشتر»). */
    label: ReactNode;
    /** A muted summary of the hidden values, shown while closed («نظرها فعال، فروش حضوری غیرفعال»). */
    summary?: ReactNode;
    defaultOpen?: boolean;
    /** Force it open (it also opens by itself when an invalid field inside it is revealed). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    className?: string;
    children: ReactNode;
}

/**
 * Progressive disclosure inside a card (`docs/detail-pages.md` §1.5), replacing collapsible cards: a
 * ghost row with a chevron, the label and, while closed, a muted summary of what it hides. For rarely
 * used fields only. Its open state is not persisted.
 *
 * The panel stays mounted while closed, so its fields keep their form registration and a submit can
 * find an invalid one: `revealField` dispatches `record:reveal` from the field, which opens this row.
 */
export function Disclosure({
    label,
    summary,
    defaultOpen = false,
    open: openProp,
    onOpenChange,
    className,
    children,
}: DisclosureProps) {
    const [innerOpen, setInnerOpen] = useState(defaultOpen);
    const open = openProp ?? innerOpen;
    const rootRef = useRef<HTMLDivElement>(null);
    const setOpen = (next: boolean) => {
        setInnerOpen(next);
        onOpenChange?.(next);
    };
    const onOpenChangeRef = useRef(onOpenChange);
    useEffect(() => {
        onOpenChangeRef.current = onOpenChange;
    });

    useEffect(() => {
        const node = rootRef.current;
        if (node === null) return;
        const onReveal = () => {
            setInnerOpen(true);
            onOpenChangeRef.current?.(true);
        };
        node.addEventListener(REVEAL_EVENT, onReveal);
        return () => node.removeEventListener(REVEAL_EVENT, onReveal);
    }, []);

    return (
        <Collapsible.Root
            ref={rootRef}
            open={open}
            onOpenChange={setOpen}
            data-slot="disclosure"
            className={cn("flex flex-col", className)}
        >
            <Collapsible.Trigger
                className={cn(
                    "-mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-start outline-none",
                    "transition-colors duration-150 hover:bg-accent hover:duration-0 motion-reduce:transition-none",
                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                )}
            >
                <ChevronDown
                    aria-hidden="true"
                    className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform duration-150",
                        open ? "rotate-0" : "-rotate-90 rtl:rotate-90",
                    )}
                />
                <span className="shrink-0 font-medium text-foreground text-ui">{label}</span>
                {!open && summary !== undefined && (
                    <span className="min-w-0 truncate text-meta text-muted-foreground">
                        <span aria-hidden="true">· </span>
                        {summary}
                    </span>
                )}
            </Collapsible.Trigger>
            <Collapsible.Panel keepMounted className="flex flex-col gap-4 pt-3 data-[closed]:hidden">
                {children}
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}
