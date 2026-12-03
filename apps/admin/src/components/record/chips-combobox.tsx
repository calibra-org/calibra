"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef } from "react";

import type { ComboboxOption } from "#/components/ui/combobox/combobox.types";
import { MultiCombobox } from "#/components/ui/combobox/multi-combobox";
import { X } from "#/icons";

/** The synthetic option id prefix for «ایجاد «…»». */
const CREATE_PREFIX = "__create__:";

export interface ChipsComboboxProps {
    value: (number | string)[];
    onChange: (next: (number | string)[]) => void;
    /** A fixed option list (filtered locally by label). Pass this or {@link search}. */
    options?: ComboboxOption[];
    /** Server search, called with the debounced query. */
    search?: (query: string) => Promise<ComboboxOption[]>;
    /** Labels for ids not in the current results (a saved record's selection). */
    resolve?: (ids: (number | string)[]) => Promise<ComboboxOption[]>;
    /** Offer «ایجاد «query»» when nothing matches exactly; `onCreate` returns the new option. */
    creatable?: boolean;
    onCreate?: (label: string) => Promise<ComboboxOption>;
    /** Options carry `depth` (categories): the list indents them as a tree. Purely visual. */
    tree?: boolean;
    /** The trigger's text («افزودن برچسب»). */
    placeholder: string;
    disabled?: boolean;
    /** The {@link options} are still loading: a chip whose name isn't known yet shows a placeholder, never its id. */
    loading?: boolean;
}

/** Local label filter for a fixed option list: case-insensitive, Persian-friendly `includes`. */
export function filterOptions(options: ComboboxOption[], query: string): ComboboxOption[] {
    const q = query.trim().toLocaleLowerCase();
    if (q === "") return options;
    return options.filter(
        (option) => option.label.toLocaleLowerCase().includes(q) || (option.sublabel ?? "").toLocaleLowerCase().includes(q),
    );
}

/** Append the «ایجاد» row when `query` is non-empty and no option's label matches it exactly. */
export function withCreateOption(
    options: ComboboxOption[],
    query: string,
    createLabel: (query: string) => string,
): ComboboxOption[] {
    const q = query.trim();
    if (q === "") return options;
    const exact = options.some((option) => option.label.trim().toLocaleLowerCase() === q.toLocaleLowerCase());
    if (exact) return options;
    return [...options, { id: `${CREATE_PREFIX}${q}`, label: createLabel(q) }];
}

/**
 * Selected values as tags with ×, and a search popover to add more (`docs/detail-pages.md` §2.3
 * «سازمان‌دهی»): categories as an indented tree, a brand, creatable tags. Inline create stays inside
 * the popover. Built on the admin `MultiCombobox` (Base UI Combobox), so keyboard and RTL behave like
 * every other picker.
 */
export function ChipsCombobox({
    value,
    onChange,
    options,
    search,
    resolve,
    creatable = false,
    onCreate,
    placeholder,
    disabled = false,
    loading = false,
}: ChipsComboboxProps) {
    const t = useTranslations("RecordPage.chips");
    const optionsRef = useRef(options);
    useEffect(() => {
        optionsRef.current = options;
    }, [options]);

    const onSearch = useCallback(
        async (query: string) => {
            const found = search !== undefined ? await search(query) : filterOptions(optionsRef.current ?? [], query);
            return creatable && onCreate !== undefined ? withCreateOption(found, query, (q) => t("create", { query: q })) : found;
        },
        [search, creatable, onCreate, t],
    );

    const onResolve = useCallback(
        async (ids: (number | string)[]) => {
            if (resolve !== undefined) return resolve(ids);
            return (optionsRef.current ?? []).filter((option) => ids.includes(option.id));
        },
        [resolve],
    );

    const onSelectionChange = (next: (number | string)[]) => {
        const created = next.find((id) => typeof id === "string" && id.startsWith(CREATE_PREFIX));
        if (created === undefined || onCreate === undefined) {
            onChange(next);
            return;
        }
        const label = String(created).slice(CREATE_PREFIX.length);
        const rest = next.filter((id) => id !== created);
        void onCreate(label).then((option) => onChange([...rest, option.id]));
    };

    return (
        <MultiCombobox
            selectedIds={value}
            onSelectionChange={onSelectionChange}
            onSearch={onSearch}
            onResolve={onResolve}
            preload={options !== undefined}
            disabled={disabled}
            labels={{
                placeholder,
                search: t("search"),
                empty: t("empty"),
                remove: t("remove"),
                clearAll: t("clearAll"),
            }}
            renderChip={(chip, remove) => {
                /**
                 * The combobox resolves chip names once, on mount; options that arrive later (a cold
                 * taxonomy query) still name the chip here instead of leaving it at «#22».
                 */
                const option = options?.find((candidate) => candidate.id === chip.id) ?? chip;
                if (loading && option === chip && chip.label === `#${chip.id}`) {
                    return (
                        <span
                            key={String(chip.id)}
                            aria-hidden="true"
                            className="inline-flex h-6 w-16 animate-pulse rounded-md bg-muted motion-reduce:animate-none"
                        />
                    );
                }
                return (
                    <span
                        key={String(option.id)}
                        className="inline-flex h-6 max-w-[14rem] items-center gap-1 rounded-md bg-muted ps-2 pe-0.5 text-meta text-muted-foreground"
                    >
                        <span className="truncate text-foreground">{option.label}</span>
                        {!disabled && (
                            <button
                                type="button"
                                aria-label={t("removeNamed", { label: option.label })}
                                onClick={remove}
                                className="grid size-5 shrink-0 place-items-center rounded-sm outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                <X className="size-3" aria-hidden="true" />
                            </button>
                        )}
                    </span>
                );
            }}
        />
    );
}
