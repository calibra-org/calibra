import { cn } from "#/lib/cn";

import { type Beat, Swap } from "./admin-ui";

/**
 * A figure the story changes (۳۷ → ۳۸, ۴۵٫۸ → ۴۷٫۶): one column per character in a left-to-right box,
 * the way a number reads, and only the columns that change carry a before / after pair. Each pair
 * is stacked in one cell and `tabular-nums` keeps every digit the same width, so the figure never
 * resizes; P3 rolls the changing columns vertically (8px) instead of crossfading the whole number.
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
    return (
        <span dir="ltr" className={cn("inline-flex tabular-nums", className)}>
            {from.map((char, index) =>
                char === to[index] ? (
                    // oxlint-disable-next-line react/no-array-index-key -- a column is its position in a fixed-length figure; nothing reorders
                    <span key={index}>{char}</span>
                ) : (
                    // oxlint-disable-next-line react/no-array-index-key -- a column is its position in a fixed-length figure; nothing reorders
                    <Swap key={index} beat={beat} before={char} after={to[index]} className="hx-roll" />
                ),
            )}
        </span>
    );
}
