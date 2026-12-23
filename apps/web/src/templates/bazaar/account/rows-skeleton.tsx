import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { type CountHint, countTokens } from "../cart/count-hint";
import { CountHintMark } from "../cart/count-hint-mark";

/** One class per placeholder of a counted list. */
export const ROW_SHOWN = [
    "group-data-[rows~=n1]/rows:block",
    "group-data-[rows~=n2]/rows:block",
    "group-data-[rows~=n3]/rows:block",
    "group-data-[rows~=n4]/rows:block",
    "group-data-[rows~=n5]/rows:block",
    "group-data-[rows~=n6]/rows:block",
    "group-data-[rows~=n7]/rows:block",
    "group-data-[rows~=n8]/rows:block",
] as const;

/**
 * A personal list while it loads, with as many rows as it had last time in this browser; `usual` rows
 * for a first visit, or with 0 (and for a list known to be empty) the `empty` box. Nobody is promised
 * rows that are not coming. The page remembers its count with `RememberCount`.
 */
export function RowsSkeleton({
    hint,
    usual,
    row,
    empty,
    head,
    listClassName,
    rowClassName,
}: {
    hint: CountHint;
    usual: number;
    row: ReactNode;
    empty: ReactNode;
    /** What sits above the rows, and only with them (a count, an "add" button). */
    head?: ReactNode;
    /** The list's classes, with its display behind the `group-data-rows/rows:` variant. */
    listClassName: string;
    /** The rows' own classes; `first:` counts from the first row. */
    rowClassName?: string;
}) {
    return (
        <div className="group/rows" data-rows={usual > 0 ? countTokens(hint, usual) : undefined} suppressHydrationWarning>
            <CountHintMark hint={hint} />
            <div className="group-data-rows/rows:hidden">{empty}</div>
            {head ? <div className="hidden group-data-rows/rows:block">{head}</div> : null}
            <div aria-hidden="true" className={cn("hidden", listClassName)}>
                {ROW_SHOWN.map((shown) => (
                    <div key={shown} className={cn("hidden", rowClassName, shown)}>
                        {row}
                    </div>
                ))}
            </div>
        </div>
    );
}
