"use client";

import { type ConstraintReason, type Slide, type SlidesField as SlidesFieldDefinition, pageView } from "@calibra/composer";
import { slideStatus } from "@calibra/composer/bazaar";
import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    type ScreenReaderInstructions,
    type UniqueIdentifier,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ImageOff, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatNumber } from "#/lib/format";

import type { FieldControlProps } from "../../registries";
import { useEditor, useEditorStore } from "../../state/context";
import { cn, Notice, Spinner } from "../../ui";

import { addImages, commitAdopting, previewLegacy, slidesOf, slidesTarget } from "./actions";
import { rememberMedia, useMediaInfo } from "./media";
import { legacyPlacementOf, moveSlide, patchSlide, removeSlide } from "./model";
import { SlideForm, STATUS_TONE } from "./slide-form";

/**
 * The `slides` field control (banner sections: hero, promo tiles, banner pair, single banner): a
 * drag-and-drop grid of slide thumbnails (dnd-kit sortable: pointer, touch and keyboard, with
 * localized announcements) plus an "add" tile that takes dropped files or opens the file picker,
 * and the selected slide's settings below. Opening a section that still reads the shop's legacy
 * banner placement first adopts those banners into the draft as one undoable step.
 *
 * Every change is a `setting` command through the store, so it is validated by the same package
 * the API uses, lands in the undo history and autosaves to the private draft (shoppers see it only
 * after Publish).
 */
export function SlidesField({ field, sectionId, disabled }: FieldControlProps<Slide[]>) {
    const t = useTranslations("composer.sections.slides_editor");
    const tSections = useTranslations("composer.sections");
    const locale = useLocale();
    const store = useEditorStore();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const refs = useEditor((s) => s.refs);
    /** Re-read the section from the store on every change (undo / redo included). */
    const doc = useEditor((s) => s.doc);
    const definition = field as SlidesFieldDefinition;
    const target = useMemo(
        () => (sectionId ? slidesTarget(store, sectionId) : null),
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- `doc` is the trigger: the target is read from the store's current document
        [store, sectionId, doc],
    );
    const legacy = target ? legacyPlacementOf(target.settings) : null;
    /** A legacy section shows today's banners (read-only preview) until the first real change copies them in. */
    const [preview, setPreview] = useState<{ section: string; slides: Slide[] } | null>(null);
    const slides = target ? (legacy ? (preview?.section === sectionId ? preview.slides : []) : slidesOf(target.settings)) : [];
    const locked = disabled || !writable;
    const [selected, setSelected] = useState<string | null>(null);
    const [message, setMessage] = useState<{ tone: "info" | "danger" | "success"; text: string } | null>(null);
    const [busy, setBusy] = useState(false);
    /** One clock per mount for the status chips (render stays pure). */
    const [now] = useState(() => Date.now());

    useEffect(() => rememberMedia(refs.media), [refs]);

    const sectionLabel = useMemo(() => {
        const type = sectionId ? findType(store, sectionId) : null;
        const name = type?.replace(/^bazaar\./, "") ?? "";
        return name && tSections.has(`${name}.label`) ? tSections(`${name}.label`) : t("add_label");
    }, [store, sectionId, t, tSections]);

    const reasonText = useCallback(
        (reason: ConstraintReason | "network") => (reason === "network" ? t("network") : t("refused")),
        [t],
    );

    /** A section still reading the shop's legacy banners: load them to show (nothing is written). */
    const previewFor = legacy && sectionId ? sectionId : null;
    useEffect(() => {
        if (!previewFor) return;
        let active = true;
        void previewLegacy(store, previewFor).then((loaded) => {
            if (!active) return;
            if (loaded) setPreview({ section: previewFor, slides: loaded });
            else setMessage({ tone: "danger", text: reasonText("network") });
        });
        return () => {
            active = false;
        };
    }, [previewFor, store, reasonText]);

    const current = slides.find((slide) => slide.id === selected) ?? slides[0] ?? null;
    const currentIndex = current ? slides.indexOf(current) : -1;

    /** The canvas shows the slide being edited (the carousel holds still in the editor). */
    useEffect(() => {
        if (sectionId && currentIndex >= 0) store.frame.send({ kind: "slide", id: sectionId, index: currentIndex });
    }, [sectionId, currentIndex, store]);

    const commit = (next: Slide[], label: string, coalesce?: string) => {
        if (!target) return;
        const refused = commitAdopting(store, target, next, label, coalesce);
        setMessage(refused ? { tone: "danger", text: reasonText(refused) } : null);
    };

    const add = async (files: File[]) => {
        if (!sectionId || files.length === 0) return;
        setBusy(true);
        setMessage(null);
        const result = await addImages(store, sectionId, files, {
            locale,
            altFallback: sectionLabel,
            label: t("add_label"),
        });
        setBusy(false);
        const problems = result.skipped.map(({ name, problem }) => {
            if (problem === "type") return t("file_type", { name });
            if (problem === "size") return t("file_size", { name });
            if (problem === "full") return t("file_full", { name });
            return t("upload_failed", { name });
        });
        if (result.refused) problems.unshift(reasonText(result.refused));
        if (problems.length > 0) setMessage({ tone: "danger", text: problems.join(" · ") });
        const latest = sectionId ? slidesTarget(store, sectionId) : null;
        if (result.added > 0 && latest) setSelected(slidesOf(latest.settings).at(-1)?.id ?? null);
    };

    if (!target || !sectionId) return null;

    if (legacy && (locked || preview?.section !== sectionId)) {
        return (
            <Notice tone="info" live={false}>
                {locked ? t("legacy_read_only") : t("legacy_loading")}
            </Notice>
        );
    }

    const full = slides.length >= definition.max;
    return (
        <div className="flex flex-col gap-3" data-testid="slides-field">
            <div className="flex items-center justify-between text-body-sm">
                <span className="font-bold">{t("list_label")}</span>
                <span className="text-muted-foreground tabular-nums">
                    {t("count", { count: formatNumber(slides.length, locale), max: formatNumber(definition.max, locale) })}
                </span>
            </div>

            <SortableSlides
                slides={slides}
                aspect={definition.aspect.desktop}
                now={now}
                selected={current?.id ?? null}
                disabled={locked}
                onSelect={setSelected}
                onMove={(from, to) => commit(moveSlide(slides, from, to), t("move_label"))}
                trailing={full ? null : <AddTile disabled={locked || busy} busy={busy} onFiles={(files) => void add(files)} />}
            />

            {full ? <p className="text-caption text-muted-foreground">{t("full", { max: definition.max })}</p> : null}
            {definition.recommendedMin && slides.length > 0 && slides.length < definition.recommendedMin ? (
                <Notice tone="info" plain live={false}>
                    {t("few", { min: definition.recommendedMin })}
                </Notice>
            ) : null}
            {slides.length === 0 ? <p className="text-body-sm text-muted-foreground">{t("empty")}</p> : null}
            {message ? (
                <Notice tone={message.tone} live>
                    {message.text}
                </Notice>
            ) : null}

            {current ? (
                <SlideForm
                    key={current.id}
                    slide={current}
                    index={currentIndex}
                    sectionId={sectionId}
                    field={definition}
                    now={now}
                    disabled={locked}
                    onPatch={(patch, coalesce) => commit(patchSlide(slides, current.id, patch), t("edit_label"), coalesce)}
                    onRemove={() => {
                        const index = slides.findIndex((slide) => slide.id === current.id);
                        commit(removeSlide(slides, current.id), t("remove_label"));
                        setSelected(slides[index + 1]?.id ?? slides[index - 1]?.id ?? null);
                    }}
                />
            ) : null}
        </div>
    );
}

function findType(store: ReturnType<typeof useEditorStore>, sectionId: string): string | null {
    const { doc, page } = store.getState();
    for (const list of Object.values(pageView(doc, page)?.zones ?? {})) {
        const found = list.find((section) => section.id === sectionId);
        if (found) return found.type;
    }
    return null;
}

/** The thumbnails grid: sortable by pointer, touch and keyboard; click / Enter selects a slide. */
function SortableSlides({
    slides,
    aspect,
    now,
    selected,
    disabled,
    onSelect,
    onMove,
    trailing,
}: {
    slides: Slide[];
    aspect: [number, number];
    now: number;
    selected: string | null;
    disabled: boolean;
    onSelect: (id: string) => void;
    onMove: (from: number, to: number) => void;
    trailing: ReactNode;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const locale = useLocale();
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );
    const ids = slides.map((slide) => slide.id);
    const position = (id: UniqueIdentifier) => formatNumber(ids.indexOf(String(id)) + 1, locale);
    const name = (id: UniqueIdentifier) => t("slide_label", { index: position(id) });
    const count = formatNumber(ids.length, locale);
    const idsKey = ids.join(",");

    const accessibility = useMemo<{ announcements: Announcements; screenReaderInstructions: ScreenReaderInstructions }>(
        () => ({
            screenReaderInstructions: { draggable: t("dnd.instructions") },
            announcements: {
                onDragStart: ({ active }) => t("dnd.picked", { item: name(active.id), position: position(active.id), count }),
                onDragOver: ({ active, over }) =>
                    over ? t("dnd.moved", { item: name(active.id), position: position(over.id), count }) : undefined,
                onDragEnd: ({ active, over }) =>
                    over
                        ? t("dnd.dropped", { item: name(active.id), position: position(over.id), count })
                        : t("dnd.cancelled", { item: name(active.id), position: position(active.id) }),
                onDragCancel: ({ active }) => t("dnd.cancelled", { item: name(active.id), position: position(active.id) }),
            },
        }),
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- name / position derive from `ids` and `locale`, listed instead
        [t, idsKey, locale, count],
    );

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (!over || active.id === over.id) return;
        onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    };

    return (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={accessibility}>
            <SortableContext items={ids} strategy={rectSortingStrategy} disabled={disabled}>
                <ul className="grid grid-cols-3 gap-2" aria-label={t("list_label")} data-testid="slides-strip">
                    {slides.map((slide, index) => (
                        <SlideThumb
                            key={slide.id}
                            slide={slide}
                            index={index}
                            aspect={aspect}
                            now={now}
                            selected={slide.id === selected}
                            disabled={disabled}
                            onSelect={() => onSelect(slide.id)}
                        />
                    ))}
                    {trailing ? <li>{trailing}</li> : null}
                </ul>
            </SortableContext>
        </DndContext>
    );
}

function SlideThumb({
    slide,
    index,
    aspect,
    now,
    selected,
    disabled,
    onSelect,
}: {
    slide: Slide;
    index: number;
    aspect: [number, number];
    now: number;
    selected: boolean;
    disabled: boolean;
    onSelect: () => void;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const locale = useLocale();
    const info = useMediaInfo(slide.image.media_id);
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
        id: slide.id,
        disabled,
    });
    const status = slideStatus(slide, now);
    const label = t("slide_label", { index: formatNumber(index + 1, locale) });
    return (
        <li
            ref={setNodeRef}
            style={{ transform: CSS.Transform.toString(transform), transition }}
            className={cn("relative", isDragging && "z-10 opacity-80")}
            data-testid="slide-thumb"
            data-slide-id={slide.id}
        >
            <button
                type="button"
                onClick={onSelect}
                aria-pressed={selected}
                aria-label={`${label} · ${t(`status.${status}`)}`}
                style={{ aspectRatio: `${aspect[0]} / ${aspect[1]}` }}
                className={cn(
                    "block w-full overflow-hidden rounded-control border bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    selected ? "border-accent ring-2 ring-accent" : "border-border",
                    status !== "live" && "opacity-60",
                )}
            >
                {info ? (
                    /* oxlint-disable-next-line nextjs/no-img-element -- editor-only thumbnail of the shop's own media */
                    <img src={info.thumb ?? info.url} alt="" className="size-full object-cover" draggable={false} />
                ) : (
                    <ImageOff aria-hidden="true" className="m-auto size-4 text-muted-foreground" />
                )}
            </button>
            <span
                aria-hidden="true"
                className={`pointer-events-none absolute start-1 bottom-1 size-2 rounded-full ring-1 ring-surface ${STATUS_TONE[status]}`}
            />
            <button
                type="button"
                ref={setActivatorNodeRef}
                {...attributes}
                {...listeners}
                aria-label={t("drag_handle", { index: formatNumber(index + 1, locale) })}
                disabled={disabled}
                className="absolute end-0.5 top-0.5 grid size-6 cursor-grab touch-none place-items-center rounded-control bg-surface/90 text-muted-foreground shadow-xs hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:hidden"
            >
                <GripVertical className="size-3.5" />
            </button>
        </li>
    );
}

/** The "add" tile: click to pick files, or drop them on it. */
function AddTile({ disabled, busy, onFiles }: { disabled: boolean; busy: boolean; onFiles: (files: File[]) => void }) {
    const t = useTranslations("composer.sections.slides_editor");
    const input = useRef<HTMLInputElement>(null);
    const [over, setOver] = useState(false);
    const onDrop = (event: DragEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setOver(false);
        if (!disabled) onFiles([...event.dataTransfer.files]);
    };
    return (
        <>
            <button
                type="button"
                disabled={disabled}
                onClick={() => input.current?.click()}
                onDragOver={(event) => {
                    if (disabled || !event.dataTransfer.types.includes("Files")) return;
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                aria-label={t("add")}
                data-testid="slides-add"
                className={cn(
                    "grid size-full min-h-14 place-items-center rounded-control border border-dashed border-border-strong text-muted-foreground",
                    "hover:border-accent hover:text-accent-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
                    over && "border-accent bg-accent-soft text-accent-ink",
                )}
            >
                {busy ? <Spinner className="size-4" /> : <Plus aria-hidden="true" className="size-5" />}
            </button>
            <input
                ref={input}
                type="file"
                accept="image/*"
                multiple
                hidden
                data-testid="slides-file-input"
                onChange={(event) => {
                    onFiles([...(event.target.files ?? [])]);
                    event.target.value = "";
                }}
            />
        </>
    );
}
