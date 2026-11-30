"use client";

import { directionFor, type Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { railEdges, railScrollDelta } from "../lib/rail";

import { ChevronBack, ChevronForward } from "./layout";
import { iconButtonClasses } from "./styles";
import { useDragScroll } from "./use-drag-scroll";

/**
 * The client half of a {@link Rail}: the native scroll-snap viewport (server-rendered children pass
 * straight through) plus desktop arrow buttons that page it with `scrollBy`. Touch devices simply
 * swipe — the arrows are `hidden` below `lg` and disabled at either end. A mouse can also drag the
 * rail ({@link useDragScroll}). RTL-aware.
 */
export function RailViewport({
    label,
    children,
    className,
    arrows = true,
}: {
    label: string;
    children: ReactNode;
    className?: string;
    arrows?: boolean;
}) {
    const t = useTranslations("bazaar.common");
    const rtl = directionFor(useLocale() as Locale) === "rtl";
    const ref = useRef<HTMLUListElement>(null);
    const [edges, setEdges] = useState({ atStart: true, atEnd: false });
    useDragScroll(ref);

    const measure = useCallback(() => {
        const el = ref.current;
        if (el) setEdges(railEdges(el));
    }, []);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        measure();
        el.addEventListener("scroll", measure, { passive: true });
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => {
            el.removeEventListener("scroll", measure);
            observer.disconnect();
        };
    }, [measure]);

    const page = (direction: "forward" | "back") => {
        const el = ref.current;
        if (!el) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollBy({ left: railScrollDelta(direction, el.clientWidth, rtl), behavior: reduced ? "auto" : "smooth" });
    };

    /**
     * At an end the arrow fades out but stays focusable (`aria-disabled`, click ignored): hiding or
     * disabling the button the shopper just pressed would drop their focus to the page.
     */
    const arrow =
        "absolute top-1/2 z-10 hidden -translate-y-1/2 shadow-float transition-opacity aria-disabled:pointer-events-none aria-disabled:opacity-0 lg:inline-grid";
    return (
        <div className="relative">
            <ul
                ref={ref}
                aria-label={label}
                className={cn(
                    "flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto overscroll-x-contain scrollbar-none lg:scroll-px-0",
                    "pointer-fine:cursor-grab data-dragging:cursor-grabbing data-dragging:select-none",
                    className,
                )}
            >
                {children}
            </ul>
            {arrows ? (
                <>
                    <button
                        type="button"
                        onClick={() => {
                            if (!edges.atStart) page("back");
                        }}
                        aria-disabled={edges.atStart || undefined}
                        aria-label={t("previous")}
                        className={cn(iconButtonClasses({ variant: "surface", size: "md" }), arrow, "-start-3")}
                    >
                        <ChevronBack className="size-5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (!edges.atEnd) page("forward");
                        }}
                        aria-disabled={edges.atEnd || undefined}
                        aria-label={t("next")}
                        className={cn(iconButtonClasses({ variant: "surface", size: "md" }), arrow, "-end-3")}
                    >
                        <ChevronForward className="size-5" />
                    </button>
                </>
            ) : null}
        </div>
    );
}
