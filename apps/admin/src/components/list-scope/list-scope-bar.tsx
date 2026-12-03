"use client";

import type { ReactNode } from "react";

import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { X } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export interface ListScopeBarProps {
    /** What the list is narrowed to, as a phrase: «نقدهای محصول», «سفارش‌های مشتری». */
    label: string;
    /** The record's name; `undefined` while it loads (a skeleton holds its place). */
    name: ReactNode | undefined;
    /** The record's own page, so the owner can go back to it. */
    href?: string;
    /** Accessible name of the record link («باز کردن محصول …»). */
    hrefLabel?: string;
    /** A 24px thumbnail, avatar or icon tile before the name. */
    media?: ReactNode;
    /** The scoped total, already formatted («۲۰ نقد»); omitted until known. */
    summary?: ReactNode;
    /** «نمایش همه»: drops the scope and shows the whole list. */
    clearLabel: string;
    onClear: () => void;
    className?: string;
}

/**
 * The band that says a list is narrowed to one record (one product's reviews, one customer's orders,
 * one coupon's orders, one tax class's rates, one category's products) and lets the owner leave it.
 *
 * ```
 * [label]  [thumb] Record name ↗  · 20 reviews                       [× Show all]
 * ```
 *
 * It sits between the page header and the tabs, so it is the first thing read under the title. The
 * accent-subtle wash marks it as the active selection (spec §2.4.2) without a stripe or a ring; the
 * name links back to the record; «نمایش همه» clears the scope in one URL write. One component for
 * every scoped list, so the scope always reads and leaves the same way.
 */
export function ListScopeBar({
    label,
    name,
    href,
    hrefLabel,
    media,
    summary,
    clearLabel,
    onClear,
    className,
}: ListScopeBarProps) {
    return (
        <section
            aria-label={label}
            data-slot="list-scope-bar"
            className={cn(
                "flex min-h-10 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-accent-subtle py-1.5 ps-3 pe-1.5",
                className,
            )}
        >
            <span className="shrink-0 text-accent-subtle-foreground text-meta">{label}</span>
            <span className="flex min-w-0 flex-1 items-center gap-2">
                {media === undefined ? null : <span className="flex shrink-0 items-center">{media}</span>}
                {name === undefined ? (
                    <Skeleton className="h-4 w-40" />
                ) : href === undefined ? (
                    <span className="min-w-0 truncate font-medium text-foreground text-ui">{name}</span>
                ) : (
                    <Link
                        href={href as never}
                        prefetch={false}
                        aria-label={hrefLabel}
                        className="min-w-0 truncate font-medium text-foreground text-ui underline-offset-4 hover:underline focus-visible:underline"
                    >
                        {name}
                    </Link>
                )}
                {summary === undefined ? null : (
                    <span className="shrink-0 text-muted-foreground text-meta tabular-nums">
                        <span aria-hidden="true">· </span>
                        {summary}
                    </span>
                )}
            </span>
            <Button
                variant="ghost"
                size="sm"
                onClick={onClear}
                className="ms-auto shrink-0 text-muted-foreground hover:text-foreground"
            >
                <X aria-hidden="true" />
                {clearLabel}
            </Button>
        </section>
    );
}

/** The 24px square a scope's thumbnail or icon sits in, on a card tile so it reads on the accent wash. */
export function ScopeMedia({ src, icon }: { src?: string | null; icon?: ReactNode }) {
    if (src !== undefined && src !== null && src.length > 0) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- media bucket URL differs per environment; a 24px thumb gains nothing from next/image
            <img src={src} alt="" loading="lazy" className="size-6 rounded-md bg-card object-cover ring-1 ring-border-subtle" />
        );
    }
    return (
        <span
            aria-hidden="true"
            className="grid size-6 place-items-center rounded-md bg-card text-muted-foreground ring-1 ring-border-subtle [&_svg]:size-3.5"
        >
            {icon}
        </span>
    );
}
