"use client";

import { checkPlainText, type LocalizedText, type SectionInstance, type TextField } from "@calibra/composer";
import {
    DndContext,
    type DragEndEvent,
    type DragMoveEvent,
    type DragStartEvent,
    PointerSensor,
    TouchSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import { Lock, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useAnnounce } from "../a11y/announcer";
import { useReasonText, useSectionName } from "../a11y/labels";
import { SectionIcon } from "../gallery/section-icon";
import { useEditorUi } from "../panels/editor-ui";
import { useMediaQuery } from "../panels/use-media-query";
import type { TextRule } from "../protocol";
import { useEditor, useEditorStore } from "../state/context";
import { SectionToolbar, TOOLBAR_HEIGHT } from "../toolbar/section-toolbar";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, Spinner, useToast } from "../ui";

import {
    autoScrollStep,
    type Box,
    dropTarget,
    framePlacement,
    seamAt,
    spanOf,
    toFrameY,
    toolbarTop,
    toOverlay,
    type Viewport,
} from "./geometry";
import { useFrameView } from "./use-frame-view";

/**
 * The canvas: the real shop page in a same-origin iframe (`?_cmp=frame`), and over it the shell's
 * overlay with every piece of editor chrome: hover outline + type chip, selection outline + the
 * floating toolbar, "+" insertion slots on the seams next to the hovered / selected section, the
 * striped veil of sections hidden on the previewed device, lock badges on the header and footer,
 * and, while dragging, the insertion line and a ghost. The overlay never takes pointer events
 * except on its own controls, so the page scrolls and hovers as usual.
 *
 * A desktop preview narrower than the template's desktop step keeps the desktop width and is
 * scaled down; the phone preview is a 390px device frame, or the full width with no frame when the
 * editor itself is phone-sized (then the section actions dock in a bottom bar with 44px targets).
 * Labels drawn over the page (section names, locks, "hidden") follow the PAGE's direction, not the
 * editor's: an English preview in a Persian editor labels its sections from the left.
 */

const PHONE = 390;
const MIN_DESKTOP = 1024;

interface DragState {
    id: string;
    zone: string;
    from: number;
    startY: number;
    clientY: number;
    /** Pointer y in overlay pixels (where the ghost is drawn). */
    overlayY: number;
    startX: number;
    clientX: number;
    /** Pointer x in overlay pixels (the ghost follows the pointer). */
    overlayX: number;
    target: { index: number; y: number | null } | null;
}

function pointer(event: Event | null): { x: number; y: number } {
    if (!event) return { x: 0, y: 0 };
    if ("clientY" in event && typeof event.clientY === "number") {
        return { x: (event as MouseEvent).clientX, y: event.clientY };
    }
    const touch = (event as TouchEvent).touches?.[0] ?? (event as TouchEvent).changedTouches?.[0];
    return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 };
}

/** Physical inline placement of a chip at the box's start or end edge, in the PAGE's direction. */
function edge(box: Box, side: "start" | "end", width: number, rtl: boolean): CSSProperties {
    const atLeft = (side === "start") !== rtl;
    return atLeft ? { left: Math.max(4, box.left) } : { right: Math.max(4, width - (box.left + box.width)) };
}

export function Canvas({
    src,
    onFrameKeyDown,
    contentLocale = "fa",
}: {
    src: string;
    onFrameKeyDown: (event: KeyboardEvent) => void;
    /** The preview's content language (its direction places the labels drawn over the page). */
    contentLocale?: string;
}) {
    const t = useTranslations("composer.editor");
    const store = useEditorStore();
    const ui = useEditorUi();
    const commands = useSectionCommands();
    const nameOf = useSectionName();
    const reasonText = useReasonText();
    const announce = useAnnounce();
    const toast = useToast();
    const device = useEditor((s) => s.device);
    const doc = useEditor((s) => s.doc);
    const page = useEditor((s) => s.page);
    const manifest = useEditor((s) => s.manifest);
    const selection = useEditor((s) => s.selection);
    const storeHover = useEditor((s) => s.hover);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const reveal = useEditor((s) => s.reveal);
    /** A phone-sized editor: full-bleed preview, section actions in a bottom bar. */
    const narrow = !useMediaQuery("(min-width: 48rem)");

    const containerRef = useRef<HTMLDivElement | null>(null);
    const overlayRef = useRef<HTMLDivElement | null>(null);
    const [frameEl, setFrameEl] = useState<HTMLIFrameElement | null>(null);
    const [available, setAvailable] = useState({ width: 0, height: 0 });
    const [overlayHover, setOverlayHover] = useState<string | null>(null);
    const [lingering, setLingering] = useState<string | null>(null);
    const [drag, setDragState] = useState<DragState | null>(null);
    const dragRef = useRef<DragState | null>(null);
    const setDrag = (next: DragState | null) => {
        dragRef.current = next;
        setDragState(next);
    };

    const keyRef = useRef(onFrameKeyDown);
    useEffect(() => {
        keyRef.current = onFrameKeyDown;
    }, [onFrameKeyDown]);
    const onFrameWindow = useCallback((win: Window) => {
        const listener = (event: KeyboardEvent) => keyRef.current(event);
        win.addEventListener("keydown", listener);
        return () => win.removeEventListener("keydown", listener);
    }, []);
    const view = useFrameView(frameEl, onFrameWindow);
    const rtl = (view.locale ?? contentLocale) !== "en";

    useLayoutEffect(() => {
        const node = containerRef.current;
        if (!node) return;
        const measure = () => {
            const style = getComputedStyle(node);
            const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
            const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
            setAvailable({ width: Math.max(0, node.clientWidth - padX), height: Math.max(0, node.clientHeight - padY) });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const placement = framePlacement(device, available, { phone: narrow ? available.width : PHONE, minDesktop: MIN_DESKTOP });
    const stage = { width: placement.width * placement.scale, height: placement.height * placement.scale };
    const viewport: Viewport = { scrollX: view.scrollX, scrollY: view.scrollY, scale: placement.scale };

    /**
     * Frame → shell: a click selects (the page is already showing it, so no scroll). When the pointer
     * leaves the page for the chrome drawn over it (the "+", the toolbar), the hover lingers briefly so
     * the chrome does not vanish under the pointer.
     */
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const offSelect = store.frame.on("select", (message) => store.select(message.id, { scroll: false }));
        const offHover = store.frame.on("hover", (message) => {
            clearTimeout(timer);
            const previous = store.getState().hover;
            if (message.id === null && previous !== null) {
                setLingering(previous);
                timer = setTimeout(() => setLingering(null), 260);
            } else setLingering(null);
            store.hover(message.id);
        });
        return () => {
            clearTimeout(timer);
            offSelect();
            offHover();
        };
    }, [store]);

    const sections = useMemo(() => {
        const out = new Map<string, { zone: string; index: number; section: SectionInstance }>();
        for (const [zone, list] of Object.entries(doc.pages[page]?.zones ?? {})) {
            list.forEach((section, index) => out.set(section.id, { zone, index, section }));
        }
        return out;
    }, [doc, page]);

    const rects = useMemo(() => new Map(view.sections.map((rect) => [rect.id, rect])), [view.sections]);

    /** Inline-editable texts and their limits, sent whenever they change. */
    const rules = useMemo<TextRule[]>(() => {
        const out: TextRule[] = [];
        for (const { section } of sections.values()) {
            for (const field of manifest.sections[section.type]?.settings ?? []) {
                if (field.kind === "text" && field.inline && writable) {
                    out.push({ key: `${section.id}:${field.key}`, maxLength: Math.min(field.maxLength, 120) });
                }
            }
        }
        return out;
    }, [sections, manifest, writable]);
    const rulesKey = JSON.stringify(rules);
    useEffect(() => {
        if (view.ready) store.frame.send({ kind: "text-rules", rules });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- `rulesKey` is the content identity of `rules`
    }, [rulesKey, view.ready, store]);

    /** The frame collapses sections hidden on the previewed device (also right after an undo). */
    useEffect(() => {
        if (!view.ready) return;
        for (const { section } of sections.values()) {
            store.frame.send({ kind: "hidden", id: section.id, device: "mobile", hidden: section.hidden?.mobile === true });
            store.frame.send({ kind: "hidden", id: section.id, device: "desktop", hidden: section.hidden?.desktop === true });
        }
    }, [sections, view.ready, store]);

    /** Text typed on the canvas: validated like the settings panel, then one undoable step. */
    useEffect(() => {
        return store.frame.on("text-commit", (message) => {
            const located = sections.get(message.id);
            const field = located
                ? (manifest.sections[located.section.type]?.settings.find((f) => f.key === message.field) as
                      | TextField
                      | undefined)
                : undefined;
            if (!located || field?.kind !== "text") return;
            const checked = checkPlainText(message.value, { maxLength: Math.min(field.maxLength, 120) });
            const fail = (reason: string) => {
                toast({ tone: "error", title: t("toast.textInvalid", { reason }) });
                store.frame.send({ kind: "refresh" });
            };
            if (!checked.ok) {
                fail(t(`issues.${checked.code}`, { max: checked.params?.max ?? field.maxLength, min: 0 }));
                return;
            }
            const current = (located.section.settings[field.key] as LocalizedText | null) ?? { fa: "" };
            const locale = message.locale === "en" ? "en" : "fa";
            const next: LocalizedText = { ...current, [locale]: checked.value };
            const reason = commands.setting(message.id, field.key, next, t("history.text", { name: nameOf(located.section) }));
            if (reason) fail(reasonText(reason));
        });
    }, [store, sections, manifest, commands, nameOf, reasonText, toast, t]);

    const zoneBoxes = (zone: string, without?: string): (Box | null)[] =>
        (doc.pages[page]?.zones[zone] ?? []).filter((s) => s.id !== without).map((s) => rects.get(s.id) ?? null);

    const overlayBox = (id: string): Box | null => {
        const rect = rects.get(id);
        return rect ? toOverlay(rect, viewport) : null;
    };

    /** Canvas drag: the toolbar's handle; the drop index follows the pointer over the zone's sections. */
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    );

    const computeTarget = (state: DragState): DragState => {
        const overlay = overlayRef.current?.getBoundingClientRect();
        if (!overlay) return state;
        const win = frameEl?.contentWindow;
        const live: Viewport = { scrollX: win?.scrollX ?? 0, scrollY: win?.scrollY ?? 0, scale: placement.scale };
        const overlayY = state.clientY - overlay.top;
        const overlayX = state.clientX - overlay.left;
        return { ...state, overlayY, overlayX, target: dropTarget(zoneBoxes(state.zone, state.id), toFrameY(overlayY, live)) };
    };
    const computeRef = useRef(computeTarget);
    useEffect(() => {
        computeRef.current = computeTarget;
    });

    /** While dragging near the canvas's top or bottom edge, the page scrolls under the pointer. */
    const dragging = drag?.id ?? null;
    useEffect(() => {
        if (!dragging) return;
        let frame = 0;
        const tick = () => {
            const current = dragRef.current;
            const overlay = overlayRef.current?.getBoundingClientRect();
            const win = frameEl?.contentWindow;
            if (current && overlay && win) {
                const step = autoScrollStep(current.clientY - overlay.top, overlay.height);
                if (step !== 0) {
                    win.scrollBy(0, step / placement.scale);
                    const next = computeRef.current(current);
                    dragRef.current = next;
                    setDragState(next);
                }
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [dragging, frameEl, placement.scale]);

    const onDragStart = (event: DragStartEvent) => {
        const id = (event.active.data.current as { id?: string } | undefined)?.id;
        const located = id ? sections.get(id) : undefined;
        if (!id || !located) return;
        const { x, y } = pointer(event.activatorEvent);
        setDrag(
            computeTarget({
                id,
                zone: located.zone,
                from: located.index,
                startY: y,
                clientY: y,
                overlayY: 0,
                startX: x,
                clientX: x,
                overlayX: 0,
                target: null,
            }),
        );
        ui.setDragging(id);
        announce(
            t("dnd.pickedUp", {
                name: nameOf(located.section),
                position: located.index + 1,
                total: doc.pages[page]?.zones[located.zone]?.length ?? 0,
            }),
        );
    };
    const onDragMove = (event: DragMoveEvent) => {
        const current = dragRef.current;
        if (!current) return;
        setDrag(computeTarget({ ...current, clientY: current.startY + event.delta.y, clientX: current.startX + event.delta.x }));
    };
    const finish = (event: DragEndEvent | null) => {
        const current = dragRef.current;
        setDrag(null);
        ui.setDragging(null);
        if (!current) return;
        const name = nameOf(sections.get(current.id)?.section ?? current.id);
        if (!event || !current.target || current.target.index === current.from) {
            announce(t("dnd.cancelled", { name }));
            return;
        }
        commands.moveTo(current.id, current.target.index, current.zone);
    };

    /**
     * After a structural change the boxes the frame last reported are stale until it reports again
     * (the server render can move a section far from where the optimistic order put it): the
     * selection, hover and toolbar hide meanwhile instead of outlining the wrong place.
     */
    const structure = useMemo(
        () => [...sections.values()].map(({ zone, section }) => `${zone}:${section.id}`).join(","),
        [sections],
    );
    const [staleRects, setStaleRects] = useState<{ structure: string; rects: unknown } | null>(null);
    const lastStructure = useRef(structure);
    useEffect(() => {
        if (lastStructure.current === structure) return;
        lastStructure.current = structure;
        setStaleRects({ structure, rects: view.sections });
        const timer = setTimeout(() => setStaleRects(null), 900);
        return () => clearTimeout(timer);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a structure change marks the current boxes stale
    }, [structure]);
    const stale = staleRects !== null && staleRects.rects === view.sections;

    /**
     * Bring a moved / inserted / duplicated section into view once its new box is known, and flash
     * it so the eye finds it. Re-checked on every report for a moment (a server refresh can move it
     * again), scrolling only while it is off screen.
     */
    const [flashedSeq, setFlashedSeq] = useState(0);
    const flash = reveal && reveal.seq !== flashedSeq ? reveal : null;
    const revealing = useRef<string | null>(null);
    useEffect(() => {
        if (!reveal) return;
        revealing.current = reveal.id;
        const flashTimer = setTimeout(() => setFlashedSeq(reveal.seq), 1400);
        const revealTimer = setTimeout(() => {
            if (revealing.current === reveal.id) revealing.current = null;
        }, 2500);
        return () => {
            clearTimeout(flashTimer);
            clearTimeout(revealTimer);
        };
    }, [reveal]);
    useEffect(() => {
        const pending = revealing.current ? { id: revealing.current } : null;
        if (!pending || stale) return;
        const rect = rects.get(pending.id);
        if (!rect) return;
        const box = toOverlay(rect, viewport);
        const offscreen = box.top + box.height < 24 || box.top > stage.height - 24;
        if (offscreen) store.frame.send({ kind: "scroll-to", id: pending.id });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- re-checked on each frame report only
    }, [view.sections, stale]);

    const hoverId = drag || stale ? null : (overlayHover ?? storeHover ?? lingering);
    const selectedBox = selection && !stale ? overlayBox(selection) : null;
    const hoverBox = hoverId && hoverId !== selection ? overlayBox(hoverId) : null;
    /** The toolbar never sits over the locked header (its nav row stays readable while the hero is selected). */
    const headerRect = view.locked.find((rect) => rect.zone === "header");
    const headerBottom = headerRect ? toOverlay(headerRect, viewport).top + toOverlay(headerRect, viewport).height : -Infinity;
    const rawToolbarAt = selectedBox && !drag && !narrow ? toolbarTop(selectedBox, TOOLBAR_HEIGHT, stage.height) : null;
    const toolbarAt =
        rawToolbarAt !== null && selectedBox && rawToolbarAt < headerBottom + 4 && selectedBox.top >= headerBottom - 4
            ? Math.min(headerBottom + 8, selectedBox.top + Math.max(8, selectedBox.height - TOOLBAR_HEIGHT - 8))
            : rawToolbarAt;
    const flashBox = flash && !stale ? overlayBox(flash.id) : null;

    /** The outline's drag: dim the section and draw where it would land. */
    const outlineDrop = ui.outlineDrop;
    const outlineLine = (() => {
        if (!outlineDrop) return null;
        const boxes = zoneBoxes(outlineDrop.zone, outlineDrop.id);
        const y = seamAt(boxes, outlineDrop.index);
        const span = spanOf(boxes);
        return y === null || !span ? null : { y: (y - viewport.scrollY) * viewport.scale, span };
    })();
    const dimmedId = drag?.id ?? outlineDrop?.id ?? null;
    const dimmedBox = dimmedId ? overlayBox(dimmedId) : null;

    const slotsFor = (id: string | null) => {
        if (!id || !writable) return [];
        const located = sections.get(id);
        if (!located) return [];
        const zone = manifest.pages[page]?.zones.find((z) => z.key === located.zone);
        if (!zone || zone.locked || zone.accepts.length === 0) return [];
        const boxes = zoneBoxes(located.zone);
        const span = spanOf(boxes);
        if (!span) return [];
        return [located.index, located.index + 1].flatMap((index) => {
            const y = seamAt(boxes, index);
            return y === null ? [] : [{ key: `${located.zone}:${index}`, zone: located.zone, index, y, span }];
        });
    };
    const slots = drag
        ? []
        : [...slotsFor(selection), ...slotsFor(hoverId)].filter(
              (slot, index, all) => all.findIndex((other) => other.key === slot.key) === index,
          );

    const veils = [...sections.values()].flatMap(({ section }) => {
        const hiddenHere = section.hidden?.[device] === true;
        if (!hiddenHere) return [];
        const box = overlayBox(section.id);
        if (!box) return [];
        const both = section.hidden?.mobile && section.hidden?.desktop;
        return [{ id: section.id, box, label: t(`canvas.hiddenOn.${both ? "both" : device}`) }];
    });

    const dragLine = drag?.target?.y != null ? (drag.target.y - viewport.scrollY) * viewport.scale : null;
    const dragSpan = drag ? spanOf(zoneBoxes(drag.zone)) : null;

    return (
        <DndContext
            sensors={sensors}
            autoScroll={false}
            onDragStart={onDragStart}
            onDragMove={onDragMove}
            onDragEnd={finish}
            onDragCancel={() => finish(null)}
            accessibility={{ announcements: QUIET, screenReaderInstructions: { draggable: t("dnd.instructions") } }}
        >
            <div
                ref={containerRef}
                className={cn(
                    "relative min-h-0 min-w-0 flex-1 overflow-hidden bg-muted",
                    narrow ? "p-0" : device === "mobile" ? "px-4 py-5" : "p-3",
                )}
                data-tour="select"
            >
                <div
                    className={cn(
                        "cmp-stage-enter relative mx-auto overflow-hidden bg-surface",
                        narrow && "rounded-none shadow-none ring-0",
                        !narrow &&
                            (device === "mobile"
                                ? "rounded-[2.25rem] shadow-float ring-[10px] ring-foreground"
                                : "rounded-card shadow-card-hover ring-1 ring-border"),
                    )}
                    style={{ width: stage.width, height: stage.height }}
                    data-device={device}
                >
                    <iframe
                        ref={(node) => {
                            store.frame.attach(node);
                            setFrameEl(node);
                        }}
                        key={src}
                        src={src}
                        title={t("canvas.label")}
                        data-testid="composer-canvas"
                        className="absolute top-0 block border-0 bg-surface"
                        style={{
                            left: 0,
                            width: placement.width,
                            height: placement.height,
                            transform: placement.scale === 1 ? undefined : `scale(${placement.scale})`,
                            transformOrigin: "0 0",
                        }}
                    />
                    {!view.ready ? (
                        <div className="absolute inset-0 grid place-items-center bg-surface/80 text-body-sm text-muted-foreground motion-popover">
                            <span className="flex items-center gap-2">
                                <Spinner className="size-4" />
                                {t("canvas.loading")}
                            </span>
                        </div>
                    ) : null}
                    <div
                        ref={overlayRef}
                        dir={rtl ? "rtl" : "ltr"}
                        className="pointer-events-none absolute inset-0 overflow-hidden"
                        data-testid="composer-overlay"
                    >
                        {view.locked.map((rect) => {
                            const box = toOverlay(rect, viewport);
                            const top = rect.zone === "header" ? box.top + box.height - 11 : box.top + 6;
                            if (top < -30 || top > stage.height) return null;
                            /** At the zone's inline-END corner: the start holds the shop's logo. */
                            return (
                                <span
                                    key={rect.zone}
                                    className="absolute flex items-center gap-1 rounded-pill bg-surface/90 px-2 py-0.5 text-caption text-muted-foreground shadow-xs ring-1 ring-border"
                                    style={{ top, ...edge(box, "end", stage.width, rtl) }}
                                    data-testid={`composer-locked-${rect.zone}`}
                                >
                                    <Lock aria-hidden="true" className="size-3" />
                                    {t(`canvas.locked.${rect.zone}`)}
                                </span>
                            );
                        })}
                        {veils.map((veil) => (
                            <div
                                key={veil.id}
                                className="cmp-veil absolute rounded-control"
                                style={{ top: veil.box.top, left: veil.box.left, width: veil.box.width, height: veil.box.height }}
                            >
                                <span className="absolute start-2 top-2 rounded-pill bg-foreground px-2 py-0.5 text-caption font-medium text-background">
                                    {veil.label}
                                </span>
                            </div>
                        ))}
                        {dimmedBox ? (
                            <div
                                aria-hidden="true"
                                className="absolute rounded-control bg-surface/60 outline-1 outline-accent/50 outline-dashed"
                                style={{
                                    top: dimmedBox.top,
                                    left: dimmedBox.left,
                                    width: dimmedBox.width,
                                    height: dimmedBox.height,
                                }}
                                data-testid="composer-drag-source"
                            />
                        ) : null}
                        {flashBox ? (
                            <div
                                key={flash?.seq}
                                aria-hidden="true"
                                className="cmp-flash-ring absolute rounded-control"
                                style={{ top: flashBox.top, left: flashBox.left, width: flashBox.width, height: flashBox.height }}
                            />
                        ) : null}
                        {hoverBox && hoverId ? (
                            <Outline
                                box={hoverBox}
                                kind="hover"
                                label={nameOf(sections.get(hoverId)?.section ?? hoverId)}
                                width={stage.width}
                                rtl={rtl}
                                icon={iconOf(sections.get(hoverId)?.section.type)}
                            />
                        ) : null}
                        {selectedBox && selection && !drag ? (
                            <Outline
                                box={selectedBox}
                                kind="selected"
                                label={nameOf(sections.get(selection)?.section ?? selection)}
                                width={stage.width}
                                rtl={rtl}
                                icon={iconOf(sections.get(selection)?.section.type)}
                            />
                        ) : null}
                        {slots.map((slot) => {
                            const y = (slot.y - viewport.scrollY) * viewport.scale;
                            if (y < -16 || y > stage.height + 16) return null;
                            const left = (slot.span.left - viewport.scrollX) * viewport.scale;
                            return (
                                <InsertSlot
                                    key={slot.key}
                                    y={y}
                                    left={left}
                                    width={slot.span.width * viewport.scale}
                                    label={t("slot.addHere")}
                                    onEnter={() => setOverlayHover(hoverId)}
                                    onLeave={() => setOverlayHover(null)}
                                    onClick={() => ui.gallery.open({ zone: slot.zone, index: slot.index })}
                                />
                            );
                        })}
                        {selection && toolbarAt !== null && selectedBox ? (
                            <div onPointerEnter={() => setOverlayHover(null)}>
                                <SectionToolbar
                                    key={selection}
                                    id={selection}
                                    style={{ top: toolbarAt, ...edge(selectedBox, "end", stage.width, rtl) }}
                                />
                            </div>
                        ) : null}
                        {drag && dragLine !== null && dragSpan ? (
                            <div
                                className={cn(
                                    "absolute h-1 rounded-pill transition-[top] duration-100 ease-out",
                                    drag.target?.index === drag.from ? "bg-muted-foreground/50" : "bg-accent",
                                )}
                                style={{
                                    top: dragLine - 2,
                                    left: (dragSpan.left - viewport.scrollX) * viewport.scale,
                                    width: dragSpan.width * viewport.scale,
                                }}
                                data-testid="composer-drop-line"
                            />
                        ) : null}
                        {outlineLine ? (
                            <div
                                className="absolute h-1 rounded-pill bg-accent transition-[top] duration-100 ease-out"
                                style={{
                                    top: outlineLine.y - 2,
                                    left: (outlineLine.span.left - viewport.scrollX) * viewport.scale,
                                    width: outlineLine.span.width * viewport.scale,
                                }}
                                data-testid="composer-outline-drop-line"
                            />
                        ) : null}
                        {drag ? (
                            <span
                                className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-tile bg-surface px-3 py-2 text-body-sm font-bold whitespace-nowrap text-foreground shadow-float ring-2 ring-accent"
                                style={{ top: drag.overlayY, left: drag.overlayX }}
                                data-testid="composer-drag-ghost"
                            >
                                <SectionIcon
                                    name={iconOf(sections.get(drag.id)?.section.type)}
                                    className="size-4 text-accent-ink"
                                />
                                {nameOf(sections.get(drag.id)?.section ?? drag.id)}
                            </span>
                        ) : null}
                    </div>
                    {drag ? (
                        <div
                            className="absolute inset-0 z-30 cursor-grabbing"
                            onWheel={(event) => frameEl?.contentWindow?.scrollBy(0, event.deltaY)}
                        />
                    ) : null}
                </div>
                {narrow && selection && !drag && !stale ? (
                    <SectionToolbar key={`docked-${selection}`} id={selection} docked style={{}} />
                ) : null}
                {placement.scale < 1 ? (
                    <p className="pointer-events-none absolute bottom-1 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 rounded-pill bg-surface/90 px-2 text-caption text-muted-foreground">
                        {t("canvas.frameNote", { width: MIN_DESKTOP })}
                    </p>
                ) : null}
            </div>
        </DndContext>
    );

    function iconOf(type: string | undefined): string | undefined {
        return type ? manifest.sections[type]?.icon : undefined;
    }
}

const QUIET = {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
};

function Outline({
    box,
    kind,
    label,
    width,
    rtl,
    icon,
}: {
    box: Box;
    kind: "hover" | "selected";
    label: string;
    width: number;
    rtl: boolean;
    icon: string | undefined;
}) {
    const chipTop = box.top >= 26 ? box.top - 24 : box.top + 4;
    return (
        <>
            <div
                className={cn(
                    "absolute rounded-control transition-[top,left,width,height] duration-150 ease-out motion-reduce:transition-none",
                    kind === "selected" ? "ring-2 ring-accent" : "ring-1 ring-accent/70",
                )}
                style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
                data-testid={kind === "selected" ? "composer-selection" : "composer-hover"}
            />
            <span
                className={cn(
                    "absolute flex h-5 items-center gap-1 rounded-control px-1.5 text-caption font-medium",
                    kind === "selected" ? "bg-accent text-accent-foreground" : "bg-accent-soft text-accent-ink",
                )}
                style={{ top: chipTop, ...edge(box, "start", width, rtl) }}
            >
                <SectionIcon name={icon} className="size-3" />
                {label}
            </span>
        </>
    );
}

function InsertSlot({
    y,
    left,
    width,
    label,
    onClick,
    onEnter,
    onLeave,
}: {
    y: number;
    left: number;
    width: number;
    label: string;
    onClick: () => void;
    onEnter: () => void;
    onLeave: () => void;
}) {
    return (
        <div
            className="group/slot pointer-events-auto absolute flex h-7 items-center justify-center"
            style={{ top: y - 14, left, width }}
            onPointerEnter={onEnter}
            onPointerLeave={onLeave}
            data-tour="insert"
        >
            <span
                aria-hidden="true"
                className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-pill bg-accent opacity-0 transition-opacity duration-150 group-hover/slot:opacity-100 group-focus-within/slot:opacity-100"
            />
            <button
                type="button"
                aria-label={label}
                title={label}
                onClick={onClick}
                data-testid="composer-insert-slot"
                className="relative grid size-7 place-items-center rounded-full bg-surface text-accent-ink shadow-popover ring-1 ring-accent/50 transition-[scale,background-color] duration-150 pressable hover:scale-110 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
                <Plus aria-hidden="true" className="size-4" />
            </button>
        </div>
    );
}
