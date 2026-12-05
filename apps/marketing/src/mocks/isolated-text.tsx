import { Fragment, type ReactNode } from "react";

/**
 * A Latin run inside Persian demo data: a model or brand name such as «A56», and every word of a
 * spaced one («Tab S9 FE», «MX Master 3S») in one run, so its words keep their left-to-right order.
 */
const LATIN_RUN = /(?:[A-Za-z][A-Za-z0-9.-]*|[0-9]+[A-Za-z][A-Za-z0-9.-]*)(?: +[A-Za-z0-9][A-Za-z0-9.-]*)*/g;

/**
 * Demo data rendered as text with each Latin run isolated in `<bdi lang="en" dir="ltr">`, the same
 * markup the catalog's `richTags.bdi` writes: «گوشی سامسونگ A56» keeps its model name left to right
 * and marked English, even where a `truncate` box ellipsises it. Text with no Latin returns as is
 * (no wrapper, no extra element).
 */
export function IsolatedText({ text }: { text: string }): ReactNode {
    const runs = [...text.matchAll(LATIN_RUN)];
    if (runs.length === 0) return text;
    const parts: ReactNode[] = [];
    let at = 0;
    for (const run of runs) {
        const start = run.index ?? 0;
        if (start > at) parts.push(text.slice(at, start));
        parts.push(
            <bdi key={start} lang="en" dir="ltr">
                {run[0]}
            </bdi>,
        );
        at = start + run[0].length;
    }
    if (at < text.length) parts.push(text.slice(at));
    return <Fragment>{parts}</Fragment>;
}
