import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

import { CopyButton } from "./copy-field";

/**
 * Read-only facts (`docs/detail-pages.md` §1.6): a fixed label column (`text-meta` muted) beside the
 * values (`text-ui`), 10px between rows. `columns={2}` sets two pairs side by side from `lg` (product
 * specs). Replaces `InfoRow`'s full-width split.
 */
export function KeyValueList({ columns = 1, className, children }: { columns?: 1 | 2; className?: string; children: ReactNode }) {
    return (
        <dl
            className={cn(
                "grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5",
                columns === 2 && "lg:grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)_minmax(6rem,8.5rem)_minmax(0,1fr)]",
                className,
            )}
        >
            {children}
        </dl>
    );
}

export interface KeyValueProps {
    label: ReactNode;
    value: ReactNode;
    /** A raw value to copy; adds a copy button after the value. */
    copy?: string;
    copyLabel?: string;
    /** Native tooltip on the value (the absolute date behind a relative one). */
    title?: string;
}

/** One fact in a {@link KeyValueList}. An empty value reads «—». */
export function KeyValue({ label, value, copy, copyLabel, title }: KeyValueProps) {
    const empty = value === null || value === undefined || value === "" || value === false;
    return (
        <>
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="flex min-w-0 items-center gap-1 text-foreground text-ui" title={title}>
                <span className="min-w-0 break-words">{empty ? "—" : value}</span>
                {copy !== undefined && copy !== "" && <CopyButton value={copy} label={copyLabel} className="-my-1" />}
            </dd>
        </>
    );
}
