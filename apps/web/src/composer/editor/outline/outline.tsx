"use client";

import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    DragOverlay,
    type DragOverEvent,
    type DragStartEvent,
    KeyboardSensor,
    PointerSensor,
    TouchSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { pageDefinitionOf, pageView } from "@raayti/composer";
import type { SectionInstance, ZoneDefinition } from "@raayti/composer";
import { Eye, EyeOff, GripVertical, Lock, Plus, SlidersHorizontal, Settings2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, memo, useEffect, useMemo, useRef, useState } from "react";

import { useReadOnlyReason } from "../a11y/blocked";
import { useLabel, useSectionName } from "../a11y/labels";
import { SectionIcon } from "../gallery/section-icon";
import { type HintTone, sectionHintView, type ShownHint } from "../hints-ui/collect";
import { HintDot, HintList } from "../hints-ui/hint-list";
import { useHints, useSectionHints } from "../hints-ui/use-hints";
import { useEditorUi } from "../panels/editor-ui";
import { setOutlineDrop } from "../panels/outline-drop";
import { SettingsBody } from "../panels/settings-panel";
import { useEditor, useEditorStore } from "../state/context";
import type { EditorState } from "../state/store";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, FOCUS_RING, ScrollArea, Sheet, Tooltip } from "../ui";

import { useFlip } from "./use-flip";

/**
 * The page outline: every zone in render order (locked header / footer shown with a lock), each
 * dynamic zone a drag-and-drop list (dnd-kit: pointer and touch, localized screen-reader
 * announcements; the dragged row lifts and a dashed placeholder marks where it lands, and the
 * canvas draws the same insertion line). It is the complete keyboard surface, as ONE tab stop
 * (roving tabindex): `↑/↓` (`Home`/`End`) walk the rows, `Enter` selects and scrolls the canvas,
 * `Alt+↑/↓` moves the section, `S` opens its settings, `H` hides or shows it on the previewed device,
 * `Delete` deletes it (undoable), `Ctrl/⌘+D` duplicates it.
 */

/** The one row of the outline that is in the tab order (the selected one, else the first). */
function rovingId(state: EditorState): string | null {
    const zones = pageView(state.doc, state.page)?.zones ?? {};
    let first: string | null = null;
    for (const zone of pageDefinitionOf(state.manifest, state.page)?.zones ?? []) {
        if (zone.locked) continue;
        for (const section of zones[zone.key] ?? []) {
            if (section.id === state.selection) return section.id;
            first ??= section.id;
        }
    }
    return first;
}

const ROW_SELECTOR = '[data-testid="composer-outline-select"]';

/** Moves focus to another row button of the same outline (`delta` rows away, or the first / last). */
function focusRow(from: HTMLElement, to: "next" | "previous" | "first" | "last"): void {
    const root = from.closest('[data-outline-root=""]');
    const rows = [...(root?.querySelectorAll<HTMLElement>(ROW_SELECTOR) ?? [])];
    const index = rows.indexOf(from);
    let target: HTMLElement | undefined;
    if (to === "first") target = rows[0];
    else if (to === "last") target = rows.at(-1);
    else target = rows[index + (to === "next" ? 1 : -1)];
    target?.focus();
}
export function OutlinePanel() {
    const t = useTranslations("composer.editor.outline");
    return (
        <section
            aria-label={t("title")}
            data-tour="outline"
            data-testid="composer-outline"
            className="flex min-h-0 flex-1 flex-col"
        >
            <OutlineBody />
        </section>
    );
}

/** On a phone-sized editor the outline is a bottom sheet. */
export function OutlineSheet() {
    const t = useTranslations("composer.editor.outline");
    const ui = useEditorUi();
    return (
        <Sheet open={ui.outlineOpen} onOpenChange={ui.setOutlineOpen} title={t("title")} detent="half" scrollArea>
            <OutlineBody inSheet />
        </Sheet>
    );
}

const NO_SECTIONS: SectionInstance[] = [];

function OutlineBody({ inSheet = false }: { inSheet?: boolean }) {
    const t = useTranslations("composer.editor");
    const label = useLabel();
    const manifest = useEditor((s) => s.manifest);
    const page = useEditor((s) => s.page);
    const composition = useEditor((s) => pageView(s.doc, s.page));
    const ui = useEditorUi();
    const hints = useHints();
    const definition = pageDefinitionOf(manifest, page);
    const zones = composition?.zones ?? {};
    if (!definition) return null;
    const total = Object.values(zones).reduce((sum, list) => sum + list.length, 0);

    /** A page with settings and no sections (sign-in): its settings are the sidebar, no extra step. */
    if (definition.zones.length === 0) {
        const body = <SettingsBody key={page} target={{ kind: "page" }} />;
        if (inSheet) return body;
        return (
            <>
                <div className="flex h-12 shrink-0 items-center border-b border-divider px-3">
                    <h2 className="min-w-0 truncate text-body font-bold">{label(definition.label)}</h2>
                </div>
                <ScrollArea className="flex-1" label={label(definition.label)}>
                    {body}
                </ScrollArea>
            </>
        );
    }

    const content = (
        <div className="flex flex-col gap-1 p-2 pb-6" data-outline-root="">
            {hints.page.length > 0 ? (
                <div className="px-1 pb-2">
                    <HintList sectionId={null} hints={hints.page} />
                </div>
            ) : null}
            {definition.settings.length > 0 ? (
                <button
                    type="button"
                    onClick={() => ui.openSettings({ kind: "page" })}
                    className={cn(
                        "mb-1 flex h-10 items-center gap-2 rounded-control px-2 text-body-sm font-medium text-foreground hover:bg-muted pressable-row",
                        FOCUS_RING,
                    )}
                    data-testid="composer-page-settings"
                >
                    <SlidersHorizontal aria-hidden="true" className="size-4 text-muted-foreground" />
                    {t("outline.pageSettings")}
                </button>
            ) : null}
            {definition.zones.map((zone) => (
                <Zone key={zone.key} zone={zone} title={label(zone.label)} sections={zones[zone.key] ?? NO_SECTIONS} />
            ))}
        </div>
    );

    if (inSheet) return content;
    return (
        <>
            <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-divider px-3">
                <h2 className="text-body font-bold">{t("outline.title")}</h2>
                <span className="text-caption text-muted-foreground tabular-nums">{t("outline.count", { count: total })}</span>
            </div>
            <ScrollArea className="flex-1" label={t("outline.title")}>
                {content}
            </ScrollArea>
        </>
    );
}

/** Memoized: a change elsewhere in the document (another zone, a setting of another section) leaves it alone. */
const Zone = memo(function Zone({ zone, title, sections }: { zone: ZoneDefinition; title: string; sections: SectionInstance[] }) {
    const t = useTranslations("composer.editor");
    const ui = useEditorUi();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    if (zone.locked) {
        return (
            <div
                className="my-0.5 flex h-10 items-center gap-2 rounded-control bg-muted/70 px-2.5 text-body-sm text-muted-foreground"
                title={t("outline.locked")}
                data-testid={`composer-outline-locked-${zone.key}`}
            >
                <Lock aria-hidden="true" className="size-3.5" />
                <span className="flex-1 truncate">{title}</span>
                <span className="sr-only">{t("outline.locked")}</span>
            </div>
        );
    }
    const canAdd = writable && zone.accepts.length > 0;
    return (
        <section aria-label={title} className="flex flex-col py-1">
            <h3 className="px-2 pt-1 pb-1.5 text-caption font-bold text-muted-foreground">{title}</h3>
            {sections.length > 0 ? (
                <SortableZone zone={zone} sections={sections} />
            ) : (
                <p className="mx-1 rounded-control border border-dashed border-border px-3 py-3 text-center text-body-sm text-muted-foreground">
                    {t("outline.emptyZone")}
                </p>
            )}
            {canAdd ? (
                <button
                    type="button"
                    onClick={() => ui.openGallery({ zone: zone.key, index: sections.length })}
                    data-testid={`composer-outline-add-${zone.key}`}
                    data-tour="insert"
                    className={cn(
                        "mx-1 mt-1 flex h-9 items-center justify-center gap-1.5 rounded-control border border-dashed border-border text-body-sm text-muted-foreground transition-colors hover:border-accent hover:bg-accent-soft/50 hover:text-accent-ink",
                        FOCUS_RING,
                    )}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("outline.addTo", { zone: title })}
                </button>
            ) : null}
        </section>
    );
});

function SortableZone({ zone, sections }: { zone: ZoneDefinition; sections: SectionInstance[] }) {
    const t = useTranslations("composer.editor.dnd");
    const commands = useSectionCommands();
    const [active, setActive] = useState<string | null>(null);
    const nameOf = useSectionName();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const ids = useMemo(() => sections.map((section) => section.id), [sections]);
    const listRef = useRef<HTMLOListElement | null>(null);
    const dropped = useRef(false);
    useFlip(listRef, ids.join(","), dropped);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const nameById = (id: string | number) => {
        const section = sections.find((candidate) => candidate.id === id);
        return section ? nameOf(section) : String(id);
    };
    const position = (id: string | number | undefined) => (id === undefined ? 0 : ids.indexOf(String(id)) + 1);
    const announcements: Announcements = {
        onDragStart: ({ active }) =>
            t("pickedUp", { name: nameById(active.id), position: position(active.id), total: ids.length }),
        onDragOver: ({ active, over }) =>
            over ? t("over", { name: nameById(active.id), position: position(over.id), total: ids.length }) : undefined,
        onDragEnd: ({ active, over }) =>
            over ? t("dropped", { name: nameById(active.id), position: position(over.id), total: ids.length }) : undefined,
        onDragCancel: ({ active }) => t("cancelled", { name: nameById(active.id) }),
    };

    const onDragStart = ({ active: picked }: DragStartEvent) => {
        const id = String(picked.id);
        setActive(id);
        setOutlineDrop({ id, zone: zone.key, index: ids.indexOf(id) });
    };
    const onDragOver = ({ active: moving, over }: DragOverEvent) => {
        if (!over) return;
        setOutlineDrop({ id: String(moving.id), zone: zone.key, index: ids.indexOf(String(over.id)) });
    };
    const settle = () => {
        setActive(null);
        setOutlineDrop(null);
    };
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        settle();
        if (!over || active.id === over.id) return;
        dropped.current = true;
        if (!commands.moveTo(String(active.id), ids.indexOf(String(over.id)), zone.key, { quiet: true })) dropped.current = false;
    };

    return (
        <DndContext
            id={`composer-outline-${zone.key}`}
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={settle}
            accessibility={{ announcements, screenReaderInstructions: { draggable: t("instructions") } }}
        >
            <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={!writable}>
                <ol ref={listRef} className="flex flex-col gap-0.5" data-testid={`composer-outline-${zone.key}`}>
                    {sections.map((section) => (
                        <Row key={section.id} section={section} />
                    ))}
                </ol>
            </SortableContext>
            <DragOverlay
                modifiers={[restrictToVerticalAxis]}
                dropAnimation={{ duration: 160, easing: "cubic-bezier(0.2, 0, 0, 1)" }}
            >
                {active ? <LiftedRow section={sections.find((section) => section.id === active) ?? null} /> : null}
            </DragOverlay>
        </DndContext>
    );
}

/** The row as it follows the pointer while dragged: lifted (shadow, a touch larger), accent ring. */
function LiftedRow({ section }: { section: SectionInstance | null }) {
    const nameOf = useSectionName();
    const manifest = useEditor((s) => s.manifest);
    if (!section) return null;
    return (
        <div className="flex h-9 scale-[1.02] cursor-grabbing items-center gap-2 rounded-control bg-surface px-2 text-body-sm font-medium shadow-float ring-2 ring-accent">
            <GripVertical aria-hidden="true" className="size-4 text-muted-foreground" />
            <SectionIcon name={manifest.sections[section.type]?.icon} className="size-4 text-accent-ink" />
            <span className="min-w-0 flex-1 truncate">{nameOf(section)}</span>
        </div>
    );
}

/**
 * One outline row. Memoized on its section instance (the document shares every section a change did
 * not touch), so typing in one section's settings re-renders one row, not the list.
 */
const Row = memo(function Row({ section }: { section: SectionInstance }) {
    const t = useTranslations("composer.editor");
    const store = useEditorStore();
    const ui = useEditorUi();
    const commands = useSectionCommands();
    const nameOf = useSectionName();
    const hints = useSectionHints(section.id);
    const manifest = useEditor((s) => s.manifest);
    const device = useEditor((s) => s.device);
    const selected = useEditor((s) => s.selection === section.id);
    const hovered = useEditor((s) => s.hover === section.id);
    const readOnly = useReadOnlyReason();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id: section.id,
        disabled: !writable,
    });
    const mainRef = useRef<HTMLButtonElement | null>(null);
    const roving = useEditor((s) => rovingId(s) === section.id);
    const name = nameOf(section);
    const definition = manifest.sections[section.type];
    const hiddenHere = section.hidden?.[device] === true;
    const hiddenBoth = section.hidden?.mobile === true && section.hidden?.desktop === true;

    useEffect(() => {
        if (selected) mainRef.current?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const mod = event.ctrlKey || event.metaKey;
        if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            event.preventDefault();
            commands.move(section.id, event.key === "ArrowUp" ? -1 : 1);
            requestAnimationFrame(() => mainRef.current?.focus());
            return;
        }
        if (mod && (event.key ?? "").toLowerCase() === "d") {
            event.preventDefault();
            commands.duplicate(section.id);
            return;
        }
        if (mod || event.altKey) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const to = { ArrowDown: "next", ArrowUp: "previous", Home: "first", End: "last" } as const;
            focusRow(event.currentTarget, to[event.key]);
            return;
        }
        if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            ui.confirmRemove.open({ id: section.id, opener: event.currentTarget });
        } else if ((event.key ?? "").toLowerCase() === "s") {
            event.preventDefault();
            store.select(section.id);
            ui.openSettings({ kind: "section", id: section.id });
        } else if ((event.key ?? "").toLowerCase() === "h") {
            event.preventDefault();
            commands.setHidden(section.id, device, !hiddenHere);
        }
    };

    return (
        <li
            ref={setNodeRef}
            data-flip-id={section.id}
            data-testid="composer-outline-row"
            data-section-id={section.id}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={cn(
                "group/row relative flex items-center gap-0.5 rounded-control pe-1 transition-colors",
                selected ? "bg-accent-soft text-accent-ink" : hovered ? "bg-muted" : "hover:bg-muted/70",
                isDragging &&
                    "bg-accent-soft/40 outline-2 outline-offset-[-2px] outline-accent/60 outline-dashed [&>*]:opacity-0",
            )}
            onPointerEnter={() => store.hover(section.id)}
            onPointerLeave={() => store.hover(null)}
        >
            <Tooltip content={readOnly} side="inline-end">
                <button
                    ref={setActivatorNodeRef}
                    type="button"
                    {...attributes}
                    {...listeners}
                    tabIndex={-1}
                    aria-label={t("outline.handle", { name })}
                    aria-disabled={!writable || undefined}
                    className={cn(
                        "grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-control text-muted-foreground opacity-60 group-hover/row:opacity-100 active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-30!",
                        FOCUS_RING,
                    )}
                >
                    <GripVertical aria-hidden="true" className="size-4" />
                </button>
            </Tooltip>
            <button
                ref={mainRef}
                type="button"
                aria-current={selected || undefined}
                tabIndex={roving ? 0 : -1}
                aria-keyshortcuts="ArrowUp ArrowDown Alt+ArrowUp Alt+ArrowDown S H Delete Control+D"
                onClick={() => store.select(selected ? null : section.id)}
                onKeyDown={onKeyDown}
                data-testid="composer-outline-select"
                className={cn(
                    "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-start text-body-sm",
                    FOCUS_RING,
                )}
            >
                <SectionIcon
                    name={definition?.icon}
                    className={cn("size-4 shrink-0", selected ? "text-accent-ink" : "text-muted-foreground")}
                />
                <span className={cn("min-w-0 flex-1 truncate", hiddenBoth && "text-muted-foreground line-through")}>{name}</span>
                {hiddenHere && !hiddenBoth ? (
                    <span
                        className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground"
                        title={t(`canvas.hiddenOn.${hiddenBoth ? "both" : device}`)}
                    >
                        <EyeOff aria-hidden="true" className="size-3.5" />
                        <span className="sr-only">{t(`canvas.hiddenOn.${hiddenBoth ? "both" : device}`)}</span>
                    </span>
                ) : null}
                {hints.length > 0 ? <HintBadge hints={hints} /> : null}
            </button>
            {definition?.deviceVisibility ? (
                <Tooltip content={readOnly} side="top">
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-pressed={hiddenBoth}
                        aria-label={t(hiddenBoth ? "outline.show" : "outline.hide", { name })}
                        title={readOnly ? undefined : t(hiddenBoth ? "outline.show" : "outline.hide", { name })}
                        aria-disabled={!writable || undefined}
                        data-testid="composer-outline-visibility"
                        onClick={() => writable && commands.setHidden(section.id, "both", !hiddenBoth)}
                        className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-opacity hover:bg-surface hover:text-foreground focus-visible:opacity-100 aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground/50 aria-disabled:hover:bg-transparent pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100",
                            (selected || hiddenBoth) && "pointer-fine:opacity-100",
                            FOCUS_RING,
                        )}
                    >
                        {hiddenBoth ? (
                            <EyeOff aria-hidden="true" className="size-4" />
                        ) : (
                            <Eye aria-hidden="true" className="size-4" />
                        )}
                    </button>
                </Tooltip>
            ) : null}
            <button
                type="button"
                tabIndex={-1}
                aria-label={t("toolbar.settings")}
                title={t("toolbar.settings")}
                onClick={() => {
                    store.select(section.id);
                    ui.openSettings({ kind: "section", id: section.id });
                }}
                className={cn(
                    "relative grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-opacity hover:bg-surface hover:text-foreground focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100",
                    (selected || hints.length > 0) && "pointer-fine:opacity-100",
                    FOCUS_RING,
                )}
            >
                <Settings2 aria-hidden="true" className="size-4" />
                <HintDot hints={hints} />
            </button>
        </li>
    );
});

const BADGE_TONE: Record<HintTone, string> = {
    warning: "bg-warning-soft text-warning-ink",
    setup: "bg-muted text-muted-foreground ring-1 ring-border",
    tip: "bg-accent-soft text-accent-ink",
};

/**
 * A row's hint badge: the section's state in the voice of its one main hint (the same sentence the
 * settings summary and the canvas placeholder show, as its tooltip). A section not set up yet reads
 * "Set up", neutral; otherwise the number of hints, amber for a warning, accent for tips.
 */
function HintBadge({ hints }: { hints: ShownHint[] }) {
    const t = useTranslations("composer.editor");
    const label = useLabel();
    const view = sectionHintView(hints);
    const tone = view.tone ?? "tip";
    const lead = view.primary ?? hints[0];
    const sentence = lead ? label(lead.message, lead.params) : "";
    return (
        <span
            className={cn("shrink-0 rounded-pill px-1.5 text-caption font-bold tabular-nums", BADGE_TONE[tone])}
            title={sentence}
            data-testid="composer-outline-hint"
            data-tone={tone}
        >
            {tone === "setup" ? t("hints.setupBadge") : hints.length}
            <span className="sr-only"> {tone === "setup" ? sentence : t("outline.hints", { count: hints.length })}</span>
        </span>
    );
}
