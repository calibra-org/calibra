"use client";

import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import {
    arrayMove,
    horizontalListSortingStrategy,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslations } from "next-intl";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { toast } from "#/components/ui/toast";
import { GripVertical, Plus, Search, Trash2, X } from "#/icons";
import { useCreateAttributeTerm } from "#/lib/products/mutations";
import { useGlobalAttributes } from "#/lib/products/queries";
import { cartesianPins } from "#/lib/products/variations-cartesian";
import { SheetFrame, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { cn } from "#/lib/utils";

import { missingVersions, outdatedVersions, variationAxes } from "../product-facts";
import type { ProductDetailFormValues } from "../schema";
import { type TermInfo, useTermIndex } from "../use-term-index";

import { useProductForm } from "./shared";

/** More versions than this are refused: a product with hundreds of combinations needs a rethink, not a click. */
export const MAX_VERSIONS = 200;

/** How many unpicked values the search list shows before asking for a narrower search. */
const LIST_LIMIT = 60;

/** One choice being edited: an attribute and its chosen values, in order. */
interface ChoiceDraft {
    attributeId: number;
    termIds: number[];
}

type Links = ProductDetailFormValues["attributeLinks"];

/**
 * Applies the sheet's choices to the form's attribute links: the edited choices become (or stay)
 * links used for versions, in the sheet's order and value order; a choice removed in the sheet stops
 * being one. Spec links (not used for versions) are untouched.
 */
export function applyChoices(links: Links, choices: readonly ChoiceDraft[]): Links {
    const byAttribute = new Map(links.map((link) => [link.attributeId, link]));
    const chosen = new Set(choices.map((choice) => choice.attributeId));
    const choiceLinks = choices.map((choice) => {
        const existing = byAttribute.get(choice.attributeId);
        return {
            attributeId: choice.attributeId,
            position: 0,
            visible: existing?.visible ?? true,
            usedForVariation: true,
            displayType: existing?.displayType ?? ("dropdown" as const),
            termIds: [...choice.termIds],
        };
    });
    const specLinks = links.filter((link) => !link.usedForVariation && !chosen.has(link.attributeId));
    return [...choiceLinks, ...specLinks].map((link, position) => ({ ...link, position }));
}

/**
 * «ویرایش انتخاب‌ها» (`docs/detail-pages.md` §2.2 item 5, 560px): the values customers pick between.
 * Each choice shows only its chosen values, as tags in drag order; a search over every value (no
 * chip wall) adds more, and a value that does not exist yet is created inline. «اعمال» writes the
 * choices to the form, adds the missing combinations as «جدید» versions and archives the ones that
 * no longer match; all of it is saved by the header Save.
 */
export function ChoicesSheet(): ReactNode {
    const t = useTranslations("Products.record.choices");
    const closeSheet = useCloseSheet();
    const onOpenChange = (_open: false) => closeSheet({ discard: true });
    const { getValues, setValue } = useProductForm();
    const attributes = useGlobalAttributes();
    /** Seeded once per opening: the layer's content mounts afresh each time the sheet opens. */
    const [initial] = useState<ChoiceDraft[]>(() =>
        getValues("attributeLinks")
            .filter((link) => link.usedForVariation)
            .map((link) => ({ attributeId: link.attributeId, termIds: [...link.termIds] })),
    );
    const [draft, setDraft] = useState<ChoiceDraft[]>(initial);
    const dirty = draft !== initial;

    const attributeIds = useMemo(() => draft.map((choice) => choice.attributeId), [draft]);
    const terms = useTermIndex(attributeIds);
    const nextLinks = applyChoices(getValues("attributeLinks"), draft);
    const versions = getValues("versions");
    const combinations = cartesianPins(variationAxes(nextLinks)).length;
    const adding = missingVersions(nextLinks, versions);
    const archiving = outdatedVersions(nextLinks, versions);
    const tooMany = combinations > MAX_VERSIONS;
    const unused = (attributes.data ?? []).filter((attribute) => !attributeIds.includes(attribute.id));

    const apply = () => {
        const archiveKeys = new Set(archiving.map((version) => version.key));
        const kept = versions
            .filter((version) => !(archiveKeys.has(version.key) && version.id === null))
            .map((version) => (archiveKeys.has(version.key) ? { ...version, status: "archived" as const } : version));
        setValue("attributeLinks", nextLinks, { shouldDirty: true });
        setValue("versions", [...kept, ...adding], { shouldDirty: true });
        onOpenChange(false);
    };

    return (
        <SheetGuard when={dirty}>
            <SheetFrame
                title={t("sheetTitle")}
                description={t("sheetDescription")}
                footer={
                    <div className="flex w-full flex-col gap-2">
                        <p className={cn("text-meta", tooMany ? "text-danger" : "text-muted-foreground")} aria-live="polite">
                            {tooMany
                                ? t("tooMany", { max: MAX_VERSIONS })
                                : [
                                      t("combinations", { count: combinations }),
                                      t("willAdd", { count: adding.length }),
                                      t("willArchive", { count: archiving.length }),
                                  ]
                                      .filter((part) => part !== "")
                                      .join(" · ")}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                                {t("cancel")}
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabledReason={tooMany ? t("tooMany", { max: MAX_VERSIONS }) : undefined}
                                onClick={apply}
                            >
                                {t("apply")}
                            </Button>
                        </div>
                    </div>
                }
            >
                <div className="flex flex-col gap-5">
                    {draft.map((choice, position) => (
                        <ChoiceEditor
                            key={choice.attributeId}
                            name={attributes.data?.find((attribute) => attribute.id === choice.attributeId)?.name ?? "…"}
                            choice={choice}
                            terms={terms.byAttribute[choice.attributeId] ?? []}
                            loading={terms.isLoading}
                            onChange={(termIds) =>
                                setDraft((current) => current.map((row, i) => (i === position ? { ...row, termIds } : row)))
                            }
                            onRemove={() => setDraft((current) => current.filter((_, i) => i !== position))}
                        />
                    ))}
                    {unused.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="choices-add-attribute" className="font-medium text-foreground text-ui">
                                {t("addAttribute")}
                            </label>
                            <Select
                                value={null}
                                onValueChange={(next) => {
                                    if (next === null || next === undefined) return;
                                    setDraft((current) => [...current, { attributeId: Number(next), termIds: [] }]);
                                }}
                            >
                                <SelectTrigger id="choices-add-attribute" className="max-w-72">
                                    <SelectValue>{() => t("addAttributePlaceholder")}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {unused.map((attribute) => (
                                        <SelectItem key={attribute.id} value={String(attribute.id)}>
                                            {attribute.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>
            </SheetFrame>
        </SheetGuard>
    );
}

/** One choice: its chosen values (drag to reorder, × to drop) and a search to add more. */
function ChoiceEditor({
    name,
    choice,
    terms,
    loading,
    onChange,
    onRemove,
}: {
    name: string;
    choice: ChoiceDraft;
    terms: TermInfo[];
    loading: boolean;
    onChange: (termIds: number[]) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("Products.record.choices");
    const [query, setQuery] = useState("");
    const create = useCreateAttributeTerm(choice.attributeId);
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );
    const byId = new Map(terms.map((term) => [term.id, term]));
    const q = query.trim().toLocaleLowerCase();
    const unpicked = terms.filter(
        (term) => !choice.termIds.includes(term.id) && (q === "" || term.name.toLocaleLowerCase().includes(q)),
    );
    const exact = terms.some((term) => term.name.trim().toLocaleLowerCase() === q);
    const searchId = `choice-${choice.attributeId}-search`;

    const onDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (over === null || active.id === over.id) return;
        const from = choice.termIds.indexOf(Number(active.id));
        const to = choice.termIds.indexOf(Number(over.id));
        if (from !== -1 && to !== -1) onChange(arrayMove(choice.termIds, from, to));
    };
    const createTerm = async () => {
        const label = query.trim();
        if (label === "") return;
        try {
            const result = await create.mutateAsync({ name: label });
            onChange([...choice.termIds, Number(result.data.id)]);
            setQuery("");
        } catch {
            toast.add({ title: t("createFailed"), data: { tone: "error" } });
        }
    };

    return (
        <section className="flex flex-col gap-2.5 rounded-md border border-border p-3" aria-label={name}>
            <header className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-foreground text-ui">{name}</h3>
                <span className="ms-auto text-meta text-muted-foreground tabular-nums">
                    {t("selected", { count: choice.termIds.length })}
                </span>
                <IconButton
                    type="button"
                    variant="ghost"
                    tone="danger"
                    size="xs"
                    aria-label={t("removeAttribute", { name })}
                    onClick={onRemove}
                >
                    <Trash2 aria-hidden="true" />
                </IconButton>
            </header>
            {choice.termIds.length === 0 ? (
                <p className="text-meta text-muted-foreground">{t("noSelection")}</p>
            ) : (
                <DndContext
                    id={`choice-${choice.attributeId}`}
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={onDragEnd}
                >
                    <SortableContext items={choice.termIds} strategy={horizontalListSortingStrategy}>
                        <ul className="flex flex-wrap gap-1.5">
                            {choice.termIds.map((id) => (
                                <ValueTag
                                    key={id}
                                    id={id}
                                    term={byId.get(id)}
                                    onRemove={() => onChange(choice.termIds.filter((value) => value !== id))}
                                />
                            ))}
                        </ul>
                    </SortableContext>
                </DndContext>
            )}
            <div className="relative">
                <label htmlFor={searchId} className="sr-only">
                    {t("search", { name })}
                </label>
                <Search
                    className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                />
                <Input
                    id={searchId}
                    value={query}
                    placeholder={t("search", { name })}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            if (unpicked.length === 1 && unpicked[0] !== undefined) {
                                onChange([...choice.termIds, unpicked[0].id]);
                                setQuery("");
                            } else if (!exact) void createTerm();
                        }
                    }}
                    className="ps-8"
                />
            </div>
            <ul className="flex max-h-56 flex-col overflow-y-auto" aria-label={t("search", { name })}>
                {loading && terms.length === 0 ? null : unpicked.length === 0 && q === "" ? null : unpicked.length === 0 ? (
                    <li className="px-2 py-1.5 text-meta text-muted-foreground">{t("noMatches")}</li>
                ) : (
                    unpicked.slice(0, LIST_LIMIT).map((term) => (
                        <li key={term.id}>
                            <label className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-ui hover:bg-accent">
                                <Checkbox checked={false} onCheckedChange={() => onChange([...choice.termIds, term.id])} />
                                {term.colorHex ? (
                                    <span
                                        aria-hidden="true"
                                        className="size-3 rounded-sm border border-border"
                                        style={{ backgroundColor: term.colorHex }}
                                    />
                                ) : null}
                                <span className="truncate">{term.name}</span>
                            </label>
                        </li>
                    ))
                )}
            </ul>
            {q !== "" && !exact && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    isLoading={create.isPending}
                    onClick={() => void createTerm()}
                >
                    <Plus aria-hidden="true" />
                    {t("createTerm", { name: query.trim() })}
                </Button>
            )}
        </section>
    );
}

/** A chosen value as a draggable tag with ×. */
function ValueTag({ id, term, onRemove }: { id: number; term: TermInfo | undefined; onRemove: () => void }) {
    const t = useTranslations("Products.record.choices");
    const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id });
    const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
    const name = term?.name ?? "…";
    return (
        <li
            ref={setNodeRef}
            style={style}
            className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md bg-muted pe-0.5 text-foreground text-meta",
                isDragging && "z-10 opacity-70",
            )}
        >
            <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={t("dragValue", { name })}
                className="grid h-full cursor-grab touch-none place-items-center ps-1 text-faint outline-none hover:text-muted-foreground focus-visible:text-foreground active:cursor-grabbing"
            >
                <GripVertical className="size-3" aria-hidden="true" />
            </button>
            {term?.colorHex ? (
                <span
                    aria-hidden="true"
                    className="size-3 rounded-sm border border-border"
                    style={{ backgroundColor: term.colorHex }}
                />
            ) : null}
            <span className="max-w-40 truncate">{name}</span>
            <button
                type="button"
                aria-label={t("removeValue", { name })}
                onClick={onRemove}
                className="grid size-5 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
                <X className="size-3" aria-hidden="true" />
            </button>
        </li>
    );
}
