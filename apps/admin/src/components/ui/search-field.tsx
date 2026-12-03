"use client";

import { useEffect, useRef, useState } from "react";

import { IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Search, X } from "#/icons";
import { cn } from "#/lib/utils";

export interface SearchFieldProps {
    /** The committed query (usually from the URL). */
    value: string;
    /** Called with the query once typing settles (`debounceMs`), on Enter at once, and on clear. */
    onValueChange: (next: string) => void;
    placeholder: string;
    /** Quiet time before a typed query is committed. 0 commits on every keystroke. */
    debounceMs?: number;
    /** Label for the clear (×) button. */
    clearLabel?: string;
    className?: string;
    /** Marks the field so page shortcuts (`/`) can focus it. */
    id?: string;
    "data-table-search"?: string;
}

/**
 * The one search box for lists and grids. What the operator types is the truth while they type:
 *
 * - The field keeps its own text and commits it after `debounceMs` of quiet (Enter commits at once).
 * - An outside `value` is adopted ONLY when it is not the echo of something this field committed
 *   (e.g. «پاک کردن فیلترها», back/forward). The old toolbars copied every `value` change back into
 *   the input, so a slow URL round-trip of "abc" overwrote "abcde" typed in the meantime.
 * - The placeholder never hard-clips: the box is wide enough for the usual hint, ends in an ellipsis
 *   when it can't fit, and carries the full text as its tooltip.
 */
export function SearchField({
    value,
    onValueChange,
    placeholder,
    debounceMs = 250,
    clearLabel,
    className,
    id,
    "data-table-search": dataTableSearch,
}: SearchFieldProps) {
    const [text, setText] = useState(value);
    /** Every value this field has committed; an incoming `value` in here is our own echo. */
    const emitted = useRef<Set<string>>(new Set([value]));
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => {
        if (emitted.current.has(value)) return;
        /** A real outside change (cleared filters, navigation): adopt it and forget older echoes. */
        emitted.current = new Set([value]);
        window.clearTimeout(timer.current);
        setText(value);
    }, [value]);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const commit = (next: string) => {
        window.clearTimeout(timer.current);
        emitted.current.add(next);
        if (emitted.current.size > 32) emitted.current = new Set([next]);
        onValueChange(next);
    };

    const onChange = (next: string) => {
        setText(next);
        window.clearTimeout(timer.current);
        if (debounceMs <= 0) commit(next);
        else timer.current = window.setTimeout(() => commit(next), debounceMs);
    };

    return (
        <div className={cn("relative w-full sm:w-72", className)}>
            <Search
                className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
            />
            <Input
                id={id}
                type="search"
                data-table-search={dataTableSearch}
                value={text}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") commit(text);
                }}
                placeholder={placeholder}
                title={placeholder}
                aria-label={placeholder}
                className={cn(
                    "h-7 text-ellipsis ps-8 placeholder:text-ellipsis [&::-webkit-search-cancel-button]:hidden",
                    text.length > 0 && clearLabel !== undefined && "pe-8",
                )}
            />
            {text.length > 0 && clearLabel !== undefined ? (
                <IconButton
                    type="button"
                    size="xs"
                    tooltip={false}
                    aria-label={clearLabel}
                    className="absolute end-0.5 top-1/2 -translate-y-1/2"
                    onClick={() => {
                        setText("");
                        commit("");
                    }}
                >
                    <X aria-hidden="true" />
                </IconButton>
            ) : null}
        </div>
    );
}
