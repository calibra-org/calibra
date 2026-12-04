import type { ReactNode } from "react";

import { cn } from "#/lib/cn";

import { type Beat, Swap } from "./admin-ui";

/**
 * A figure the story changes (۳۷ → ۳۸, ۴۵٫۸ → ۴۷٫۶): one column per character in a left-to-right box,
 * the way a number reads, and only the columns that change carry a before / after pair; a run of
 * unchanged characters stays one bare text node, so a figure costs no element it does not need. Each
 * pair is stacked in one cell and `tabular-nums` keeps every digit the same width, so the figure
 * never resizes; P3 rolls the changing columns vertically (8px) instead of crossfading the whole
 * number.
 * Figures of different lengths fall back to one whole-value swap.
 */
export function RollingNumber({
    beat,
    before,
    after,
    className,
}: {
    beat: Beat;
    before: string;
    after: string;
    className?: string;
}) {
    const from = [...before];
    const to = [...after];
    if (from.length !== to.length) {
        return <Swap beat={beat} before={before} after={after} className={cn("tabular-nums", className)} />;
    }
    const parts: ReactNode[] = [];
    let run = "";
    from.forEach((char, index) => {
        if (char === to[index]) {
            run += char;
            return;
        }
        if (run !== "") parts.push(run);
        run = "";
        parts.push(<Swap key={index} beat={beat} before={char} after={to[index]} className="hx-roll" />);
    });
    if (run !== "") parts.push(run);
    return (
        <span dir="ltr" className={cn("inline-flex tabular-nums", className)}>
            {parts}
        </span>
    );
}

/**
 * Money arriving (craft §3.4 S3): a figure that counts up in text steps instead of rolling. The
 * markup is a plain before / after swap in a left-to-right, `tabular-nums` box, so without the
 * director (no JS, reduced motion, Save-Data, `?hero=final`) it is just the final figure. `steps`
 * are the figures in between, ending on `after`, each as wide as it (`compactMillionsSteps`); the
 * director stacks them in the same cell at the beat and shows one at a time, so the box never resizes.
 */
export function CountingNumber({
    beat,
    before,
    after,
    steps,
    className,
}: {
    beat: Beat;
    before: string;
    after: string;
    steps: readonly string[];
    className?: string;
}) {
    return (
        <span dir="ltr" data-beat={beat} data-count={steps.join(" ")} className={cn("hx-swap hx-count tabular-nums", className)}>
            <span data-v="before">{before}</span>
            <span data-v="after">{after}</span>
        </span>
    );
}
