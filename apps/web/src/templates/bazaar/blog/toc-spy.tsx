"use client";

import { useEffect, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

/**
 * The side table of contents' list with scroll-spy: the heading nearest the top of the reading area
 * is marked (`aria-current="location"`) as the shopper scrolls, through one `IntersectionObserver`
 * (no scroll listener). Without JavaScript it is a plain list of anchors. Takes no messages.
 */
export function TocSpy({ entries }: { entries: { id: string; text: string; level: number }[] }) {
    const [active, setActive] = useState<string | null>(null);
    useEffect(() => {
        const targets = entries.map((entry) => document.getElementById(entry.id)).filter((el): el is HTMLElement => el !== null);
        if (targets.length === 0 || typeof IntersectionObserver === "undefined") return;
        const visible = new Set<string>();
        const observer = new IntersectionObserver(
            (records) => {
                for (const record of records) {
                    if (record.isIntersecting) visible.add(record.target.id);
                    else visible.delete(record.target.id);
                }
                const first = targets.find((target) => visible.has(target.id));
                if (first) setActive(first.id);
            },
            { rootMargin: "-80px 0px -60% 0px" },
        );
        for (const target of targets) observer.observe(target);
        return () => observer.disconnect();
    }, [entries]);
    return (
        <ol className="flex flex-col gap-0.5 text-body-sm">
            {entries.map((entry) => (
                <li key={entry.id} className={cn(entry.level === 3 && "ps-3")}>
                    <a
                        href={`#${entry.id}`}
                        aria-current={active === entry.id ? "location" : undefined}
                        className={cn(
                            "block rounded-control border-s-2 border-transparent px-2 py-1.5 leading-6 text-muted-foreground transition-colors hover:text-accent-ink",
                            "aria-[current=location]:border-accent aria-[current=location]:font-bold aria-[current=location]:text-foreground",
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
