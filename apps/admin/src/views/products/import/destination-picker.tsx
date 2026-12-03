"use client";

import { IMPORT_FIELDS, type ImportField } from "@raayti/shared/import-fields";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "#/components/ui/badge";
import { Input } from "#/components/ui/input";
import {
    MENU_ITEM_CLASS,
    MENU_ITEM_SELECTED_CLASS,
    MENU_LABEL_CLASS,
    MenuItemCheck,
    MenuTriggerChevron,
} from "#/components/ui/menu-item";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Search, XCircle } from "#/icons";
import { cn } from "#/lib/utils";

export interface DestinationPickerProps {
    value: string | null;
    onChange: (next: string | null) => void;
    /** Searched-and-focused on `/` keypress when this row is the active row. */
    autoFocus?: boolean;
    disabled?: boolean;
    /** Accessible name for the trigger, e.g. "Product field for column sku". */
    label?: string;
}

/**
 * Searchable destination dropdown for the mapping table. Lists every field from
 * `@raayti/shared/import-fields`, grouped by section (basic, pricing, stock, …). The first
 * option is always "Don't import" (= `null`), and the type chip next to each option helps the
 * operator pick the right field without needing to remember slugs.
 */
export function DestinationPicker({ value, onChange, autoFocus, disabled, label }: DestinationPickerProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.mapping");
    const tField = useTranslations("ProductsImport.fields");
    const tGroup = useTranslations("ProductsImport.groups");
    const tType = useTranslations("ProductsImport.fieldTypes");

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (open && inputRef.current !== null) {
            requestAnimationFrame(() => inputRef.current?.focus());
        }
        if (!open) setQuery("");
    }, [open]);

    useEffect(() => {
        if (autoFocus === true) setOpen(true);
    }, [autoFocus]);

    const grouped = useMemo(() => {
        const filtered = IMPORT_FIELDS.filter((field) => {
            if (query === "") return true;
            const lower = query.toLowerCase();
            if (field.key.toLowerCase().includes(lower)) return true;
            if (field.aliases.some((alias) => alias.toLowerCase().includes(lower))) return true;
            return safeTranslateField(tField, `${field.key}.label`, field.key).toLowerCase().includes(lower);
        });
        const buckets = new Map<string, ImportField[]>();
        for (const field of filtered) {
            const arr = buckets.get(field.group) ?? [];
            arr.push(field);
            buckets.set(field.group, arr);
        }
        return Array.from(buckets.entries());
    }, [query, tField]);

    const selected = useMemo(() => {
        if (value === null) return null;
        return IMPORT_FIELDS.find((f) => f.key === value) ?? null;
    }, [value]);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                className={cn(
                    "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-field px-3 py-1 text-ui transition-colors",
                    "hover:border-input-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                    disabled && "cursor-not-allowed opacity-50",
                )}
                disabled={disabled}
                aria-label={
                    label === undefined
                        ? undefined
                        : `${label}: ${selected !== null ? safeTranslateField(tField, `${selected.key}.label`, selected.key) : t("dontImport")}`
                }
            >
                {selected !== null ? (
                    <span className="flex items-center gap-2 truncate">
                        <span className="truncate">{safeTranslateField(tField, `${selected.key}.label`, selected.key)}</span>
                        <Badge variant="outline" className="font-normal text-micro">
                            {tType(selected.type)}
                        </Badge>
                    </span>
                ) : (
                    <span className="text-muted-foreground">{t("dontImport")}</span>
                )}
                <MenuTriggerChevron className="text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent className="w-72 p-0">
                <div className="relative border-b">
                    <Search className="absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t("searchField")}
                        className="h-9 border-0 ps-7 pe-2 focus-visible:ring-0 focus-visible:ring-offset-0"
                    />
                </div>
                <ul className="max-h-64 overflow-y-auto p-1">
                    <li>
                        <button
                            type="button"
                            onClick={() => {
                                onChange(null);
                                setOpen(false);
                            }}
                            className={cn(
                                MENU_ITEM_CLASS,
                                "hover:bg-accent focus-visible:bg-accent",
                                value === null && MENU_ITEM_SELECTED_CLASS,
                            )}
                        >
                            <span className="flex items-center gap-2 text-muted-foreground">
                                <XCircle className="size-4" aria-hidden />
                                {t("dontImport")}
                            </span>
                            <MenuItemCheck selected={value === null} />
                        </button>
                    </li>
                    {grouped.map(([group, fields]) => (
                        <li key={group}>
                            <div className={MENU_LABEL_CLASS}>{tGroup(group)}</div>
                            {fields.map((field) => (
                                <button
                                    type="button"
                                    key={field.key}
                                    onClick={() => {
                                        onChange(field.key);
                                        setOpen(false);
                                    }}
                                    className={cn(
                                        MENU_ITEM_CLASS,
                                        "hover:bg-accent focus-visible:bg-accent",
                                        value === field.key && MENU_ITEM_SELECTED_CLASS,
                                    )}
                                >
                                    <span className="flex items-center gap-2 truncate">
                                        <span className="truncate">
                                            {safeTranslateField(tField, `${field.key}.label`, field.key)}
                                        </span>
                                        <Badge variant="outline" className="font-normal text-micro">
                                            {tType(field.type)}
                                        </Badge>
                                    </span>
                                    <MenuItemCheck selected={value === field.key} />
                                </button>
                            ))}
                        </li>
                    ))}
                    {grouped.length === 0 ? (
                        <li className="px-3 py-4 text-center text-muted-foreground text-ui">{t("noResults")}</li>
                    ) : null}
                </ul>
            </PopoverContent>
        </Popover>
    );
}

/**
 * `useTranslations` throws when a key is missing — but the importer's field labels need to be
 * forgiving so a missing translation doesn't break the picker. Fall back to the field's stable
 * key on miss.
 */
function safeTranslateField(t: ReturnType<typeof useTranslations>, key: string, fallback: string): string {
    try {
        const value = t(key);
        if (typeof value === "string" && value.length > 0 && value !== key) return value;
        return fallback;
    } catch {
        return fallback;
    }
}
