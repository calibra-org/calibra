"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";

import { formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { DataGridCopyButton } from "./copy-button";
import { CellStack, isBlank, MutedEmpty } from "./shared";

/** Copy affordance shared by the identifier and the code chip. */
export interface CellCopy {
    /** The raw value written to the clipboard. Defaults to the cell's own value. */
    value?: string;
    /** Names what it copies («کپی کد», «کپی شمارهٔ سفارش»). */
    label: string;
}

export interface DataGridCellIdProps {
    /** The record's number (or an already-formatted string such as an invoice number). */
    value: number | string | null | undefined;
    locale: Locale;
    /** When set, the identifier is the row's link (hover underline, no colour change). */
    href?: string;
    /** Prefix `#` (default) as the prototype's order number does. */
    hash?: boolean;
    /** Hover-revealed copy button. */
    copy?: CellCopy;
    /** A muted second line (the order a return belongs to). Makes the column two-line. */
    secondary?: ReactNode;
}

/**
 * Kind 1, the identifier: `text-ui` 600 foreground `tabular-nums`, Persian digits through
 * `formatOrderNumber`, never the entity's name repeated («۱۰۰۱», not «مرجوعی ۱۰۰۱»).
 */
export function DataGridCellId({ value, locale, href, hash = true, copy, secondary }: DataGridCellIdProps) {
    if (isBlank(value)) return <MutedEmpty />;
    const text = typeof value === "number" ? formatOrderNumber(value, locale) : value;
    const label = hash ? `#${text}` : text;
    const className = "truncate font-semibold text-foreground text-ui tabular-nums";
    const id = href ? (
        <Link prefetch={false} href={href as never} className={cn(className, "underline-offset-4 hover:underline")}>
            {label}
        </Link>
    ) : (
        <span className={className}>{label}</span>
    );
    const line = (
        <span className="flex min-w-0 items-center gap-1">
            {id}
            {copy ? <DataGridCopyButton value={copy.value ?? String(value)} label={copy.label} /> : null}
        </span>
    );
    if (secondary === undefined) return line;
    return <CellStack primary={line} secondary={secondary} />;
}
DataGridCellId.displayName = "DataGridCellId";

export interface CodeChipProps {
    children: string;
    /** The code is the row's identity (a coupon): foreground 500. Default: a muted secondary machine string. */
    identity?: boolean;
    className?: string;
}

/** The LTR mono chip a Latin machine string sits in (§6.7). Never for Persian text or slugs. */
export function CodeChip({ children, identity = false, className }: CodeChipProps) {
    return (
        <bdi dir="ltr" className="min-w-0">
            <code
                title={children}
                className={cn(
                    "inline-block h-5 max-w-40 truncate rounded-sm bg-muted px-1.5 align-middle font-mono text-meta leading-5",
                    identity ? "font-medium text-foreground" : "text-muted-foreground",
                    className,
                )}
            >
                {children}
            </code>
        </bdi>
    );
}

export interface DataGridCellCodeProps {
    value: string | null | undefined;
    /** See {@link CodeChipProps.identity}. */
    identity?: boolean;
    /** When set, the chip is the row's link. */
    href?: string;
    /** Hover-revealed copy button. */
    copy?: CellCopy;
}

/** Kind 2, the code chip: `<bdi dir="ltr">` mono chip, truncated at `max-w-40`, with optional copy. */
export function DataGridCellCode({ value, identity = false, href, copy }: DataGridCellCodeProps) {
    if (isBlank(value)) return <MutedEmpty />;
    const chip = <CodeChip identity={identity}>{value}</CodeChip>;
    return (
        <span className="flex min-w-0 items-center gap-1">
            {href ? (
                <Link
                    prefetch={false}
                    href={href as never}
                    className="flex min-w-0 rounded-sm underline-offset-4 hover:underline"
                >
                    {chip}
                </Link>
            ) : (
                chip
            )}
            {copy ? <DataGridCopyButton value={copy.value ?? value} label={copy.label} /> : null}
        </span>
    );
}
DataGridCellCode.displayName = "DataGridCellCode";
