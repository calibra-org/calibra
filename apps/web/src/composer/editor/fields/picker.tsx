"use client";

import { Combobox } from "@base-ui/react/combobox";
import type { EntityRef } from "@calibra/composer";
import { Check, ChevronsUpDown, FolderTree, LayoutList, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import type { FieldControlProps } from "../registries";
import { useEditor, useEditorStore } from "../state/context";
import { cn, FOCUS_RING, fieldClasses, ScrollArea, Spinner } from "../ui";

import { FieldShell, fieldId } from "./kit";

/**
 * Collection and category pickers: a searchable list (Base UI Combobox) over the shop's own data
 * through the editor BFF (`/api/editor/pickers/*`). A section only POINTS at a collection or a
 * category; their content stays managed in the admin. The current pick is named from the draft's
 * resolved references, or from the list once the merchant has searched.
 */
interface Option {
    id: number;
    name: string;
    depth: number;
}

interface CollectionRow {
    id: number;
    slug: string;
    title: string;
}

interface CategoryRow {
    id: number;
    parent_id: number | null;
    slug: string;
    name: string;
}

function depthOf(rows: CategoryRow[], row: CategoryRow): number {
    const byId = new Map(rows.map((candidate) => [candidate.id, candidate]));
    let depth = 0;
    let parent = row.parent_id;
    while (parent !== null && depth < 6) {
        depth += 1;
        parent = byId.get(parent)?.parent_id ?? null;
    }
    return depth;
}

function usePickerSearch(kind: "collection" | "category", query: string, enabled: boolean) {
    const store = useEditorStore();
    const [options, setOptions] = useState<Option[]>([]);
    const [pending, setPending] = useState(false);
    useEffect(() => {
        if (!enabled) return;
        let active = true;
        const timer = setTimeout(async () => {
            setPending(true);
            const q = query.trim();
            const path = `pickers/${kind === "collection" ? "collections" : "categories"}${q ? `?q=${encodeURIComponent(q)}` : ""}`;
            const res = await store.api.request<CollectionRow[] | CategoryRow[]>("GET", path);
            if (!active) return;
            setPending(false);
            if (!res.ok) return;
            if (kind === "collection") {
                setOptions((res.data as CollectionRow[]).map((row) => ({ id: row.id, name: row.title, depth: 0 })));
            } else {
                const rows = res.data as CategoryRow[];
                setOptions(rows.map((row) => ({ id: row.id, name: row.name || row.slug, depth: q ? 0 : depthOf(rows, row) })));
            }
        }, 180);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [kind, query, enabled, store]);
    return { options, pending };
}

function PickerControl({
    kind,
    field,
    value,
    onChange,
    sectionId,
    disabled,
}: FieldControlProps<EntityRef | null> & { kind: "collection" | "category" }) {
    const t = useTranslations("composer.editor.fields");
    const issues = useTranslations("composer.editor.issues");
    const id = fieldId(sectionId, field);
    const refs = useEditor((s) => s.refs);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [known, setKnown] = useState<Map<number, string>>(new Map());
    const { options, pending } = usePickerSearch(kind, query, open);

    const selectedName = useMemo(() => {
        if (!value) return null;
        const ref = kind === "collection" ? refs.collections[String(value.id)]?.title : refs.categories[String(value.id)]?.name;
        return ref ?? known.get(value.id) ?? options.find((option) => option.id === value.id)?.name ?? null;
    }, [value, kind, refs, known, options]);

    const Icon = kind === "collection" ? LayoutList : FolderTree;
    const empty = field.required && !value;

    return (
        <FieldShell
            id={id}
            field={field}
            hint={
                empty ? (
                    <span className="text-warning-ink">{issues("picker_empty")}</span>
                ) : value && !selectedName ? (
                    t("missing")
                ) : undefined
            }
        >
            <Combobox.Root
                open={open}
                onOpenChange={setOpen}
                inputValue={query}
                onInputValueChange={(next) => setQuery(next)}
                value={null}
                onValueChange={(next) => {
                    const option = next as Option | null;
                    if (!option) return;
                    setKnown((current) => new Map(current).set(option.id, option.name));
                    onChange({ id: option.id });
                    setOpen(false);
                }}
                disabled={disabled}
            >
                <div className="flex items-center gap-1.5">
                    <Combobox.Trigger
                        id={id}
                        aria-describedby={`${id}-message`}
                        className={fieldClasses({
                            className: cn(
                                "flex h-11 min-w-0 flex-1 items-center gap-2 text-start",
                                empty && "border-warning bg-warning-soft/40",
                            ),
                        })}
                        data-testid={`composer-picker-${field.key}`}
                    >
                        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                        <span className={cn("min-w-0 flex-1 truncate", !selectedName && "text-muted-foreground")}>
                            {selectedName ?? (value ? t("missing") : t("pick"))}
                        </span>
                        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
                    </Combobox.Trigger>
                    {value && !field.required ? (
                        <button
                            type="button"
                            aria-label={t("clear")}
                            title={t("clear")}
                            disabled={disabled}
                            onClick={() => onChange(null)}
                            className={cn(
                                "grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-muted",
                                FOCUS_RING,
                            )}
                        >
                            <X aria-hidden="true" className="size-4" />
                        </button>
                    ) : null}
                </div>
                <Combobox.Portal>
                    <Combobox.Positioner sideOffset={6} align="start" collisionPadding={12} className="z-toast">
                        <Combobox.Popup className="w-(--anchor-width) min-w-64 overflow-hidden rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none motion-popover">
                            <div className="flex items-center gap-2 border-b border-divider px-3 py-2">
                                <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                                <Combobox.Input
                                    placeholder={kind === "collection" ? t("searchCollections") : t("searchCategories")}
                                    className="h-8 min-w-0 flex-1 bg-transparent text-field outline-none placeholder:text-muted-foreground"
                                />
                                {pending ? <Spinner className="size-4 text-muted-foreground" /> : null}
                            </div>
                            <ScrollArea className="max-h-64">
                                <Combobox.List className="flex flex-col p-1">
                                    {options.length === 0 && !pending ? (
                                        <div className="px-3 py-4 text-center text-body-sm text-muted-foreground">
                                            {t("noResults")}
                                        </div>
                                    ) : (
                                        options.map((option) => (
                                            <Combobox.Item
                                                key={option.id}
                                                value={option}
                                                className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-2 text-body-sm outline-none select-none data-highlighted:bg-muted"
                                                style={{ paddingInlineStart: `${0.5 + option.depth * 0.9}rem` }}
                                            >
                                                <span className="min-w-0 flex-1 truncate">{option.name}</span>
                                                {value?.id === option.id ? (
                                                    <Check aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
                                                ) : null}
                                            </Combobox.Item>
                                        ))
                                    )}
                                </Combobox.List>
                            </ScrollArea>
                        </Combobox.Popup>
                    </Combobox.Positioner>
                </Combobox.Portal>
            </Combobox.Root>
        </FieldShell>
    );
}

export function CollectionControl(props: FieldControlProps<EntityRef | null>) {
    return <PickerControl kind="collection" {...props} />;
}

export function CategoryControl(props: FieldControlProps<EntityRef | null>) {
    return <PickerControl kind="category" {...props} />;
}
