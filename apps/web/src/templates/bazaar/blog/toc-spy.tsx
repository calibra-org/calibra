"use client";

import { Check } from "lucide-react";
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
export function TocSpy({
    entries,
    steps,
}: {
    entries: { id: string; text: string; level: number }[];
    /**
     * The side column's look: numbered steps (Persian digits from `steps.locale`), the sections already
     * read ticked, the current one on a tinted row, and a header with `steps.title` over a reading
     * progress bar («۴۲٪»), measured from the first heading to the end of the article.
     */
    steps?: { title: string; locale: string };
}) {
    const [active, setActive] = useState<string | null>(null);
    const [progress, setProgress] = useState(0);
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
            const article = targets[0].element.closest("article");
            if (article) {
                const box = article.getBoundingClientRect();
                const span = box.height - window.innerHeight + line;
                const read = span > 0 ? (line - box.top) / span : 1;
                setProgress(bottom ? 1 : Math.min(1, Math.max(0, read)));
            }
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
    if (steps)
        return (
            <TocSteps
                entries={entries}
                active={active}
                progress={progress}
                steps={steps}
                onPick={(id) => {
                    holdUntil.current = performance.now() + CLICK_HOLD_MS;
                    setActive(id);
                }}
            />
        );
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

/** The side column's numbered outline (see `TocSpy`'s `steps`). */
function TocSteps({
    entries,
    active,
    progress,
    steps,
    onPick,
}: {
    entries: { id: string; text: string; level: number }[];
    active: string | null;
    progress: number;
    steps: { title: string; locale: string };
    onPick: (id: string) => void;
}) {
    const current = entries.findIndex((entry) => entry.id === active);
    const digits = new Intl.NumberFormat(steps.locale === "fa" ? "fa-IR" : steps.locale);
    const percent = Math.round(progress * 100);
    return (
        <div className="flex flex-col">
            <div className="flex items-baseline justify-between gap-3 px-4 pt-4">
                <p className="text-meta font-bold text-foreground">{steps.title}</p>
                <p className="text-caption text-muted-foreground tabular-nums" aria-hidden="true">
                    {digits.format(percent)}٪
                </p>
            </div>
            <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                    className="h-full origin-[inline-start] rounded-full bg-accent transition-transform duration-150 ease-out rtl:origin-right ltr:origin-left"
                    style={{ transform: `scaleX(${progress})` }}
                />
            </div>
            <ol className="flex flex-col p-2 pt-3">
                {entries.map((entry, index) => {
                    const isCurrent = index === current;
                    const done = current > index;
                    return (
                        <li key={entry.id}>
                            <a
                                href={`#${entry.id}`}
                                aria-current={isCurrent ? "location" : undefined}
                                onClick={() => onPick(entry.id)}
                                className={cn(
                                    "group flex items-start gap-2.5 rounded-control px-2 py-1.5 text-[0.8125rem] leading-6 transition-colors hover:bg-muted",
                                    isCurrent
                                        ? "bg-muted font-bold text-foreground"
                                        : done
                                          ? "text-muted-foreground"
                                          : "text-foreground/80",
                                    entry.level === 3 && "ps-9 text-caption leading-5",
                                    FOCUS_RING,
                                )}
                            >
                                {entry.level === 3 ? null : (
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold tabular-nums transition-colors",
                                            isCurrent
                                                ? "bg-accent text-accent-foreground"
                                                : done
                                                  ? "bg-accent-soft text-accent-ink"
                                                  : "bg-surface text-muted-foreground ring-1 ring-divider",
                                        )}
                                    >
                                        {done ? <Check className="size-3" strokeWidth={3} /> : digits.format(index + 1)}
                                    </span>
                                )}
                                <span className="min-w-0 flex-1 text-pretty">{entry.text}</span>
                            </a>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
