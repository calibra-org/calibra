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
