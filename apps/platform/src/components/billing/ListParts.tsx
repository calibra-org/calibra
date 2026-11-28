"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { ChevronEnd, ChevronStart } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

/**
 * Shared list chrome for the billing hub tabs: count-carrying sub-tabs, a debounced search box that
 * writes to the URL, and logical (RTL-flipping) pagination with a "1–25 of 140" label.
 */

export function SubTabs<T extends string>({
    tabs,
    value,
    counts,
    label,
    onChange,
    labelFor,
}: {
    tabs: readonly T[];
    value: T;
    counts?: Partial<Record<T, number>>;
    label: string;
    onChange: (tab: T) => void;
    labelFor: (tab: T) => string;
}) {
    const locale = useLocale();
    return (
        <div className="flex gap-1 overflow-x-auto border-border border-b" role="tablist" aria-label={label}>
            {tabs.map((key) => {
                const count = counts?.[key];
                return (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={value === key}
                        onClick={() => onChange(key)}
                        className={cn(
                            "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
                            value === key
                                ? "border-primary font-medium text-foreground"
                                : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {labelFor(key)}
                        {count !== undefined ? (
                            <span className="rounded bg-muted px-1.5 text-[11px] tabular-nums">
                                {formatNumber(count, locale)}
                            </span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
}

/** Search box that commits to `onCommit` 250ms after the operator stops typing. */
export function DebouncedSearch({
    value,
    onCommit,
    placeholder,
}: {
    value: string;
    onCommit: (q: string) => void;
    placeholder: string;
}) {
    const [draft, setDraft] = useState(value);
    const [synced, setSynced] = useState(value);
    /** Adopt an outside URL change (back button, tab switch) during render, not in an effect. */
    if (synced !== value) {
        setSynced(value);
        setDraft(value);
    }
    useEffect(() => {
        if (draft === value) return;
        const id = window.setTimeout(() => onCommit(draft), 250);
        return () => window.clearTimeout(id);
    }, [draft, value, onCommit]);
    return (
        <Input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="max-w-xs"
            data-search-input
        />
    );
}

export function Pager({
    page,
    limit,
    total,
    lastPage,
    onPage,
}: {
    page: number;
    limit: number;
    total: number;
    lastPage: number;
    onPage: (page: number) => void;
}) {
    const t = useTranslations("Billing");
    const tc = useTranslations("Common");
    const locale = useLocale();
    if (total === 0) return null;
    const from = (page - 1) * limit + 1;
    const to = Math.min(total, page * limit);
    return (
        <div className="flex items-center justify-end gap-2 text-sm">
            <span className="text-muted-foreground tabular-nums">
                {t("range", {
                    from: formatNumber(from, locale),
                    to: formatNumber(to, locale),
                    total: formatNumber(total, locale),
                })}
            </span>
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                <ChevronStart className="size-4" aria-hidden="true" />
                {tc("previous")}
            </Button>
            <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
                {tc("next")}
                <ChevronEnd className="size-4" aria-hidden="true" />
            </Button>
        </div>
    );
}
