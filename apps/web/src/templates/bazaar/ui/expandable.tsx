"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

/**
 * Long content clamped to `collapsedHeight` with a soft fade and a "show more / show less" toggle
 * (descriptions, long reviews). The toggle only appears when the content actually overflows, and
 * the server HTML is already clamped (no layout shift on hydration). Hand-rolled: Base UI
 * `Collapsible` hides its panel entirely when closed, while this keeps a clamped preview visible.
 */
export function Expandable({
    children,
    moreLabel,
    lessLabel,
    collapsedHeight = "12rem",
    className,
}: {
    children: ReactNode;
    moreLabel: string;
    lessLabel: string;
    /** Any CSS length; the clamp height while collapsed. */
    collapsedHeight?: string;
    className?: string;
}) {
    const id = useId();
    const ref = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [overflows, setOverflows] = useState(true);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 4);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const clamped = !open && overflows;
    return (
        <div className={cn("flex flex-col gap-2", className)}>
            <div
                id={id}
                ref={ref}
                className={cn("relative overflow-hidden", clamped && "mask-b-from-60%")}
                style={open ? undefined : { maxHeight: collapsedHeight }}
            >
                {children}
            </div>
            {overflows || open ? (
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={() => setOpen((v) => !v)}
                    className={cn(
                        "inline-flex items-center gap-1 self-start rounded-control py-1 text-body-sm font-bold text-accent-ink",
                        FOCUS_RING,
                    )}
                >
                    {open ? lessLabel : moreLabel}
                    <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform", open && "rotate-180")} />
                </button>
            ) : null}
        </div>
    );
}
