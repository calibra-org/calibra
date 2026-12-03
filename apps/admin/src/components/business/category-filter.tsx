"use client";

import { foldSearchText } from "@raayti/links";
import { type ReactNode, useMemo, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { SearchField } from "#/components/ui/search-field";
import { Check, ChevronDown } from "#/icons";
import { cn } from "#/lib/utils";

export interface CategoryFilterOption {
    id: number;
    name: string;
    /** 0 for a root category. */
    depth: number;
    /** «لوازم جانبی › کابل» — the parents, shown faintly under a search hit. */
    path: string;
}

export interface CategoryFilterProps {
    options: readonly CategoryFilterOption[];
    value: number | null;
    onChange: (next: number | null) => void;
    labels: {
        /** Trigger text and first row when nothing is picked («همهٔ دسته‌ها»). */
        any: string;
        /** Accessible name of the trigger («دسته‌بندی»). */
        field: string;
        search: string;
        empty: string;
        clear: string;
    };
    /** Trigger look: a compact chip (filters bar) or a regular field. */
    size?: "chip" | "field";
    className?: string;
}

/**
 * Pick one category to filter by: a searchable tree in a popover wide enough for real names
 * (a select sized to its trigger cut every name to two letters). Searching folds Persian
 * spellings (ی/ي, ک/ك, ZWNJ, digits) and also matches a category's parents, so «کابل لپ» finds
 * «لوازم جانبی لپ تاپ › کابل». Hits show their parent path; browsing shows the indented tree.
 */
export function CategoryFilter({ options, value, onChange, labels, size = "chip", className }: CategoryFilterProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const selected = value === null ? undefined : options.find((option) => option.id === value);

    const rows = useMemo(() => {
        const q = foldSearchText(query.trim());
        if (q === "") return options.map((option) => ({ option, hit: false }));
        const words = q.split(/\s+/);
        return options
            .filter((option) => {
                const haystack = foldSearchText(`${option.path} ${option.name}`);
                return words.every((word) => haystack.includes(word));
            })
            .map((option) => ({ option, hit: true }));
    }, [options, query]);

    const pick = (next: number | null) => {
        onChange(next);
        setOpen(false);
        setQuery("");
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={(props) => (
                    <button
                        type="button"
                        {...props}
                        aria-label={labels.field}
                        title={selected?.name}
                        className={cn(
                            "inline-flex min-w-0 shrink items-center gap-1 rounded-md border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                            size === "chip" ? "h-6 max-w-44 px-2 text-meta" : "h-8 max-w-64 px-2.5 text-ui",
                            selected === undefined
                                ? "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                                : "border-border-strong bg-selected text-foreground",
                            className,
                        )}
                    >
                        <span className="truncate">{selected?.name ?? labels.any}</span>
                        <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                    </button>
                )}
            />
            <PopoverContent align="start" className="flex w-72 flex-col gap-2 p-2">
                <SearchField
                    value={query}
                    onValueChange={setQuery}
                    placeholder={labels.search}
                    clearLabel={labels.clear}
                    debounceMs={0}
                    className="sm:w-full"
                />
                <div role="listbox" aria-label={labels.field} className="custom-scrollbar -mx-1 max-h-72 overflow-y-auto px-1">
                    {query.trim() === "" ? (
                        <Row selected={value === null} onSelect={() => pick(null)}>
                            {labels.any}
                        </Row>
                    ) : null}
                    {rows.length === 0 ? (
                        <p className="px-2 py-6 text-center text-meta text-muted-foreground">{labels.empty}</p>
                    ) : (
                        rows.map(({ option, hit }) => (
                            <Row
                                key={option.id}
                                selected={option.id === value}
                                onSelect={() => pick(option.id)}
                                indent={hit ? 0 : option.depth}
                                secondary={hit && option.path !== "" ? option.path : undefined}
                            >
                                {option.name}
                            </Row>
                        ))
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}

function Row({
    selected,
    onSelect,
    indent = 0,
    secondary,
    children,
}: {
    selected: boolean;
    onSelect: () => void;
    indent?: number;
    secondary?: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            role="option"
            aria-selected={selected}
            onClick={onSelect}
            className={cn(
                "flex w-full items-center gap-2 rounded-md py-1.5 pe-2 text-start text-ui outline-none transition-colors",
                "hover:bg-accent focus-visible:bg-accent",
                selected && "font-medium",
            )}
            style={{ paddingInlineStart: `${0.5 + indent * 0.875}rem` }}
        >
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{children}</span>
                {secondary !== undefined ? <span className="truncate text-faint text-micro">{secondary}</span> : null}
            </span>
            {selected ? <Check className="size-3.5 shrink-0 text-foreground" aria-hidden="true" /> : null}
        </button>
    );
}
