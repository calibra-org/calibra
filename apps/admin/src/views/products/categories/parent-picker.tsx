"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Check, ChevronDown, FolderTree } from "#/icons";
import { cn } from "#/lib/utils";

import { flattenCategoryTree } from "./build-tree";
import type { AdminCategoryLike } from "./category-inspector";

interface ParentPickerProps {
    rows: AdminCategoryLike[];
    /** Category being edited — excluded from the picker along with its descendants. */
    excludeId: number | null;
    /** Set of descendant ids of `excludeId`. Pre-computed by the inspector. */
    excludeDescendants: ReadonlySet<number>;
    value: number | null;
    onChange: (value: number | null) => void;
    disabled?: boolean;
}

/**
 * Compact tree-aware combobox used by the inspector to pick a parent category. Visually a
 * disclosure button + filterable popup; the tree inside the popup is rendered using indented
 * rows (no dashes — that's the whole point of this redesign). Built on the panel-kit
 * `DropdownMenu`, which is non-modal, so opening it never locks document scroll.
 */
export function ParentPicker({ rows, excludeId, excludeDescendants, value, onChange, disabled }: ParentPickerProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Categories.inspector.parent");
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");

    const flat = useMemo(() => {
        const adminLike = rows.map((row) => ({
            id: row.id,
            parentId: row.parentId,
            name: row.name,
            slug: row.slug,
            productCount: row.productCount ?? 0,
            imageMediaId: row.imageMediaId ?? null,
            imageUrl: row.imageUrl ?? null,
        }));
        return flattenCategoryTree(adminLike, null).filter((row) => {
            if (excludeId !== null && row.category.id === excludeId) return false;
            if (excludeDescendants.has(row.category.id)) return false;
            if (query.length === 0) return true;
            const haystack = `${row.category.name[mainLocale] ?? ""} ${row.category.slug[mainLocale] ?? ""}`.toLowerCase();
            return haystack.includes(query.toLowerCase());
        });
    }, [rows, excludeId, excludeDescendants, query, mainLocale]);

    const selectedName = useMemo(() => {
        if (value === null) return t("none");
        const match = rows.find((row) => row.id === value);
        return match?.name[mainLocale] ?? t("none");
    }, [mainLocale, rows, value, t]);

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger
                disabled={disabled}
                className={cn(
                    "inline-flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-field px-3 py-1 text-ui outline-none transition-[color,box-shadow,border-color]",
                    "hover:border-input-hover",
                    "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
                    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
                )}
            >
                <span className="flex min-w-0 items-center gap-2">
                    <FolderTree className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate text-start">{selectedName}</span>
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                sideOffset={6}
                align="start"
                className="flex max-h-80 w-[var(--anchor-width)] min-w-72 flex-col gap-1 overflow-hidden"
            >
                <div className="p-1">
                    <Input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("searchPlaceholder")}
                        className="h-8"
                    />
                </div>
                <ScrollArea viewportClassName="max-h-60">
                    <div className="flex flex-col gap-0.5 p-1">
                        <ParentOption
                            label={t("none")}
                            selected={value === null}
                            depth={0}
                            onSelect={() => {
                                onChange(null);
                                setOpen(false);
                            }}
                        />
                        {flat.map((row) => (
                            <ParentOption
                                key={row.category.id}
                                label={row.category.name[mainLocale] || t("untitled")}
                                depth={row.depth + 1}
                                selected={value === row.category.id}
                                onSelect={() => {
                                    onChange(row.category.id);
                                    setOpen(false);
                                }}
                            />
                        ))}
                        {flat.length === 0 && query.length > 0 && (
                            <div className="px-2 py-3 text-center text-muted-foreground text-meta">{t("noMatches")}</div>
                        )}
                    </div>
                </ScrollArea>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

interface ParentOptionProps {
    label: string;
    depth: number;
    selected: boolean;
    onSelect: () => void;
}

/** One parent row: the name only, indented by depth (the slug is still searchable, just not shown). */
function ParentOption({ label, depth, selected, onSelect }: ParentOptionProps) {
    return (
        <button
            type="button"
            onClick={onSelect}
            className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-ui outline-none transition-colors",
                "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent",
                selected && "bg-accent font-medium",
            )}
            style={{ paddingInlineStart: `${8 + depth * 14}px` }}
        >
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {selected && <Check className="size-3.5 shrink-0 text-selected-foreground" aria-hidden="true" />}
        </button>
    );
}
