"use client";

import { useEffect, useRef, useState } from "react";

import { activeHeadingId, isAtBottom, READING_LINE_OFFSET } from "#/lib/blog/toc-spy";
import { cn } from "#/templates/bazaar/lib/cn";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

/** How long a click on an entry holds its mark while the page scrolls to it (ms), unless the scroll ends first. */
const CLICK_HOLD_MS = 1200;

/**
 * The table of contents' list with scroll-spy: the section the reader is in is marked
 * (`aria-current="location"`, bold with a straight accent bar on the list's hairline). One passive
 * scroll + resize listener, throttled to one read per animation frame, measures the headings and asks
 * the pure `activeHeadingId` (`lib/blog/toc-spy.ts`): nothing above the first heading, the last one
 * at the page bottom. A click marks its entry at once. Without JavaScript it is a plain list of
 * anchors. Takes no messages.
 */
export function TocSpy({ entries }: { entries: { id: string; text: string; level: number }[] }) {
    const [active, setActive] = useState<string | null>(null);
    const holdUntil = useRef(0);
    useEffect(() => {
        const targets = entries.flatMap((entry) => {
            const element = document.getElementById(entry.id);
            return element ? [{ id: entry.id, element }] : [];
        });
        if (targets.length === 0) return;
        /** Measures `--sticky-top` (a `calc()` the custom property cannot resolve by itself). */
        const probe = document.createElement("div");
        probe.setAttribute("aria-hidden", "true");
        probe.style.cssText = "position:absolute;top:0;width:0;height:var(--sticky-top);visibility:hidden;pointer-events:none";
        document.body.append(probe);
        let frame = 0;
        const measure = () => {
            frame = 0;
            if (performance.now() < holdUntil.current) return;
            const line = probe.offsetHeight + READING_LINE_OFFSET;
            const bottom = isAtBottom(window.scrollY, window.innerHeight, document.documentElement.scrollHeight);
            const tops = targets.map(({ id, element }) => ({ id, top: element.getBoundingClientRect().top }));
            setActive(activeHeadingId(tops, line, bottom));
        };
        const schedule = () => {
            if (frame === 0) frame = requestAnimationFrame(measure);
        };
        const release = () => {
            holdUntil.current = 0;
            schedule();
        };
        schedule();
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule, { passive: true });
        window.addEventListener("scrollend", release, { passive: true });
        return () => {
            if (frame !== 0) cancelAnimationFrame(frame);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            window.removeEventListener("scrollend", release);
            probe.remove();
        };
    }, [entries]);
    return (
        <ol className="relative flex flex-col before:absolute before:inset-y-0 before:start-0 before:w-px before:bg-divider">
            {entries.map((entry) => (
                <li key={entry.id}>
                    <a
                        href={`#${entry.id}`}
                        aria-current={active === entry.id ? "location" : undefined}
                        onClick={() => {
                            holdUntil.current = performance.now() + CLICK_HOLD_MS;
                            setActive(entry.id);
                        }}
                        className={cn(
                            "relative block rounded-control py-1.5 ps-4 text-meta leading-6 transition-colors hover:text-foreground lg:text-[0.875rem]",
                            entry.level === 3 ? "text-muted-foreground lg:text-[0.8125rem]" : "font-medium text-foreground/75",
                            "before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-transparent before:transition-colors",
                            "aria-[current=location]:font-bold aria-[current=location]:text-foreground aria-[current=location]:before:bg-accent",
                            FOCUS_RING,
                        )}
                    >
                        {entry.text}
                    </a>
                </li>
            ))}
        </ol>
    );
}
