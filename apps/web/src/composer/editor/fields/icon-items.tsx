"use client";

import { checkPlainText, type IconItem, type IconItemsField } from "@calibra/composer";
import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { SectionIcon } from "../gallery/section-icon";
import type { FieldControlProps } from "../registries";
import { buttonClasses, cn, fieldClasses, FOCUS_RING, Toggle, ToggleGroup } from "../ui";

import { FieldShell, fieldId } from "./kit";

/**
 * A short list of promises ("fast delivery", "original goods"): each an icon from the template's
 * curated set, a title and an optional line. Reordered by drag and drop (pointer, touch, keyboard).
 * Items keep a client-only key so a row keeps its focus while the list is reordered.
 */
type Row = { key: string; item: IconItem };

let counter = 0;
const nextKey = () => `item-${(counter += 1)}`;

const TITLE_MAX = 60;
const BODY_MAX = 120;

function SortableRow({
    row,
    icons,
    onChange,
    onRemove,
    disabled,
}: {
    row: Row;
    icons: string[];
    onChange: (item: IconItem) => void;
    onRemove: () => void;
    disabled: boolean;
}) {
    const t = useTranslations("composer.editor.fields");
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id: row.key,
        disabled,
    });
    const title = row.item.title?.fa ?? "";
    const body = row.item.body?.fa ?? "";
    const titleOk = checkPlainText(title, { maxLength: TITLE_MAX }).ok && title.trim() !== "";
    return (
        <li
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={cn(
                "flex gap-1.5 rounded-tile border border-border bg-surface p-2",
                isDragging && "z-10 shadow-float ring-1 ring-accent",
            )}
        >
            <button
                ref={setActivatorNodeRef}
                type="button"
                {...attributes}
                {...listeners}
                aria-label={title || t("iconItemTitle")}
                className={cn(
                    "grid w-6 shrink-0 cursor-grab touch-none place-items-center rounded-control text-muted-foreground",
                    FOCUS_RING,
                )}
            >
                <GripVertical aria-hidden="true" className="size-4" />
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex gap-1.5">
                    <input
                        type="text"
                        value={title}
                        disabled={disabled}
                        aria-label={t("iconItemTitle")}
                        aria-invalid={!titleOk || undefined}
                        maxLength={TITLE_MAX}
                        placeholder={t("iconItemTitle")}
                        enterKeyHint="next"
                        onChange={(event) => onChange({ ...row.item, title: { ...row.item.title, fa: event.target.value } })}
                        className={fieldClasses({ invalid: !titleOk, className: "h-9 min-w-0 flex-1" })}
                    />
                </div>
                <ToggleGroup
                    value={row.item.icon}
                    onValueChange={(icon) => icon && onChange({ ...row.item, icon })}
                    label={t("iconItemIcon")}
                    disabled={disabled}
                    className="flex-wrap"
                >
                    {icons.map((icon) => (
                        <Toggle key={icon} value={icon} label={icon} className="size-8 min-w-8 px-0">
                            <SectionIcon name={icon} className="size-4" />
                        </Toggle>
                    ))}
                </ToggleGroup>
                <input
                    type="text"
                    value={body}
                    disabled={disabled}
                    aria-label={t("iconItemBody")}
                    maxLength={BODY_MAX}
                    placeholder={t("iconItemBody")}
                    enterKeyHint="done"
                    onChange={(event) => onChange({ ...row.item, body: event.target.value ? { fa: event.target.value } : null })}
                    className={fieldClasses({ className: "h-9" })}
                />
            </div>
            <button
                type="button"
                aria-label={t("iconItemRemove")}
                title={t("iconItemRemove")}
                disabled={disabled}
                onClick={onRemove}
                className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                    FOCUS_RING,
                )}
            >
                <Trash2 aria-hidden="true" className="size-4" />
            </button>
        </li>
    );
}

export function IconItemsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<IconItem[]>) {
    const t = useTranslations("composer.editor.fields");
    const definition = field as IconItemsField;
    const id = fieldId(sectionId, field);
    const items = Array.isArray(value) ? value : [];
    const [rows, setRows] = useState<Row[]>(() => items.map((item) => ({ key: nextKey(), item })));
    const lastSent = useRef(items);
    useEffect(() => {
        if (value !== lastSent.current) setRows((Array.isArray(value) ? value : []).map((item) => ({ key: nextKey(), item })));
    }, [value]);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const commit = (next: Row[]) => {
        setRows(next);
        const valid = next.every((row) => {
            const title = row.item.title?.fa ?? "";
            return title.trim() !== "" && checkPlainText(title, { maxLength: TITLE_MAX }).ok;
        });
        if (!valid) return;
        const out = next.map((row) => row.item);
        lastSent.current = out;
        onChange(out);
    };

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) return;
        const from = rows.findIndex((row) => row.key === active.id);
        const to = rows.findIndex((row) => row.key === over.id);
        commit(arrayMove(rows, from, to));
    };

    const canAdd = rows.length < definition.max && !disabled;
    return (
        <FieldShell id={id} field={field} as="heading" hint={t("iconItemMax", { max: definition.max })}>
            <DndContext
                id={id}
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToVerticalAxis, restrictToParentElement]}
                onDragEnd={onDragEnd}
            >
                <SortableContext items={rows.map((row) => row.key)} strategy={verticalListSortingStrategy}>
                    <ul className="flex flex-col gap-2">
                        {rows.map((row, index) => (
                            <SortableRow
                                key={row.key}
                                row={row}
                                icons={definition.icons}
                                disabled={disabled}
                                onChange={(item) =>
                                    commit(rows.map((candidate, at) => (at === index ? { ...candidate, item } : candidate)))
                                }
                                onRemove={() => commit(rows.filter((_, at) => at !== index))}
                            />
                        ))}
                    </ul>
                </SortableContext>
            </DndContext>
            {canAdd ? (
                <button
                    type="button"
                    onClick={() =>
                        setRows([
                            ...rows,
                            { key: nextKey(), item: { icon: definition.icons[0] ?? "", title: { fa: "" }, body: null } },
                        ])
                    }
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("iconItemAdd")}
                </button>
            ) : null}
        </FieldShell>
    );
}
