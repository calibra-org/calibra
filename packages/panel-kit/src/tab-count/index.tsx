"use client";

import { cn } from "@calibra/shared";
import { type ComponentProps, useState } from "react";

/** A per-tab count map; a key that is missing or `undefined` is "not known yet". */
export type TabCounts<K extends string> = Partial<Record<K, number | undefined>>;

/** Fold the known numbers of `counts` into `memory`, returning `memory` itself when nothing changed. */
function mergeKnownCounts<K extends string>(memory: Partial<Record<K, number>>, counts: TabCounts<K> | undefined) {
    if (counts === undefined) return memory;
    let next: Partial<Record<K, number>> | null = null;
    for (const key of Object.keys(counts) as K[]) {
        const value = counts[key];
        if (typeof value !== "number" || memory[key] === value) continue;
        next ??= { ...memory };
        next[key] = value;
    }
    return next ?? memory;
}

/**
 * Remember the last known count per tab key. Tab counts usually ride on the list query's envelope
 * (or a sibling counts query); whenever that data is momentarily `undefined` — a cold key on tab
 * switch, a refetch after invalidation, an error — the strip keeps showing the last numbers instead
 * of dropping its badges and re-measuring every tab. A count is replaced only by a newer number.
 */
export function useStableCounts<K extends string>(counts: TabCounts<K> | undefined): Partial<Record<K, number>> {
    const [memory, setMemory] = useState<Partial<Record<K, number>>>(() => mergeKnownCounts({}, counts));
    const next = mergeKnownCounts(memory, counts);
    /** Adjust state during render (React's "storing information from previous renders" pattern). */
    if (next !== memory) setMemory(next);
    return next;
}

export interface TabCountProps extends Omit<ComponentProps<"span">, "children"> {
    /** The count; `undefined` renders the neutral placeholder in the same slot. */
    count: number | undefined;
    /** Locale-aware formatter (`formatNumber`, `formatChipCount`, a parenthetical …). */
    format?: (count: number) => string;
    /** Shown until the first count is known. Never a spinner — the slot must not change shape. */
    placeholder?: string;
}

/**
 * The count slot of a tab. ALWAYS rendered — before the count is known it shows a muted placeholder
 * — with a minimum width and tabular figures, so a tab never grows or shrinks because its count
 * arrived, disappeared during a refetch, or changed digit shapes. Pair it with
 * {@link useStableCounts} so a known count never reverts to the placeholder. Appearance (pill,
 * parenthetical, active tint) comes from the host's `className` and tokens.
 */
export function TabCount({ count, format = String, placeholder = "–", className, ...props }: TabCountProps) {
    const known = count !== undefined;
    return (
        <span
            data-slot="tab-count"
            data-state={known ? "ready" : "pending"}
            aria-hidden={known ? undefined : true}
            className={cn(
                "inline-block min-w-5 shrink-0 text-center tabular-nums",
                className,
                !known && "text-muted-foreground/60",
            )}
            {...props}
        >
            {known ? format(count) : placeholder}
        </span>
    );
}
TabCount.displayName = "TabCount";
