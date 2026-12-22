"use client";

import {
    DndContext,
    type DragEndEvent,
    type DragStartEvent,
    PointerSensor,
    TouchSensor,
    useDndMonitor,
    useSensor,
    useSensors,
} from "@dnd-kit/core";
import {
    checkPlainText,
    type LocalizedText,
    pageDefinitionOf,
    pageView,
    type SectionInstance,
    type TextField,
} from "@raayti/composer";
import { Lock, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import {
    type CSSProperties,
    memo,
    type RefObject,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

import { useAnnounce } from "../a11y/announcer";
import { useReasonText, useSectionName } from "../a11y/labels";
import { SectionIcon } from "../gallery/section-icon";
import { useEditorUi } from "../panels/editor-ui";
import { useOutlineDrop } from "../panels/outline-drop";
import { useMediaQuery } from "../panels/use-media-query";
import type { TextRule } from "../protocol";
import { useEditor, useEditorStore } from "../state/context";
import { SectionToolbar, TOOLBAR_HEIGHT } from "../toolbar/section-toolbar";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, Spinner, useToast } from "../ui";

import { flowDrop, flowSeam, flowsInline, moveSteps, type Seam, type Step } from "./flow";
import { autoScrollStep, type Box, framePlacement, phonePlacement, toolbarTop } from "./geometry";
import { PhoneBottom, PhoneTop } from "./phone-frame";
import { RichBridge } from "./rich-bridge";
import { type FrameScroll, useFrameView } from "./use-frame-view";

/**
 * The canvas: the real shop page in a same-origin iframe (`?_cmp=frame`), and over it the shell's
 * overlay with every piece of editor chrome: hover outline + type chip, selection outline + the
 * floating toolbar, "+" insertion slots on the seams next to the hovered / selected section, the
 * striped veil of sections hidden on the previewed device, lock badges on the header and footer,
 * and, while dragging, the insertion line and a ghost. The overlay never takes pointer events
 * except on its own controls, so the page scrolls and hovers as usual.
 *
 * Built for 60 fps: the chrome is drawn in the frame's DOCUMENT coordinates inside one layer that
 * follows the frame's scroll with a compositor transform, written in the frame's own scroll event
 * (no React render while scrolling). Only the pieces that stay put on screen (the sticky header's
 * badge, the toolbar pinned inside a tall section) follow the scroll themselves, imperatively. A
 * drag re-renders only its own layer (line + ghost), never the canvas.
 *
 * A desktop preview narrower than the template's desktop step keeps the desktop width and is
 * scaled down; the phone preview is an iPhone (`phone-frame.tsx`) scaled down as a whole to fit, or the full width with no frame when the
 * editor itself is phone-sized (then the section actions dock in a bottom bar with 44px targets).
 * Labels drawn over the page (section names, locks, "hidden") follow the PAGE's direction, not the
 * editor's: an English preview in a Persian editor labels its sections from the left.
 */

const MIN_DESKTOP = 1024;

interface DragStart {
    id: string;
    zone: string;
    from: number;
    x: number;
    y: number;
}

type DropAt = { index: number; seam: Seam | null };

/** A stacked zone's arrows. */
const STACKED_STEPS: { previous: Step; next: Step } = { previous: "up", next: "down" };

function pointer(event: Event | null): { x: number; y: number } {
    if (!event) return { x: 0, y: 0 };
    if ("clientY" in event && typeof event.clientY === "number") {
        return { x: (event as MouseEvent).clientX, y: event.clientY };
    }
    const touch = (event as TouchEvent).touches?.[0] ?? (event as TouchEvent).changedTouches?.[0];
    return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 };
}

/** Physical inline placement of a chip at the box's start or end edge, in the PAGE's direction. */
function edge(box: Pick<Box, "left" | "width">, side: "start" | "end", width: number, rtl: boolean): CSSProperties {
    const atLeft = (side === "start") !== rtl;
    return atLeft ? { left: Math.max(4, box.left) } : { right: Math.max(4, width - (box.left + box.width)) };
}

/**
 * A seam (frame-document pixels) as an overlay line: a horizontal bar between rows, or a vertical
 * bar between two neighbours of one row (a zone that lays sections side by side). `offset` is the
 * frame scroll to subtract when drawing outside the scrolled layer.
 */
function seamStyle(seam: Seam, scale: number, offset = { x: 0, y: 0 }): CSSProperties {
    if (seam.axis === "y") {
        return {
            transform: `translate3d(0, ${(seam.y - offset.y) * scale - 2}px, 0)`,
            left: (seam.left - offset.x) * scale,
            width: seam.width * scale,
            height: 4,
        };
    }
    return {
        transform: `translate3d(${(seam.x - offset.x) * scale - 2}px, ${(seam.top - offset.y) * scale}px, 0)`,
        left: 0,
        width: 4,
        height: seam.height * scale,
    };
}

/** A frame-document box in layer pixels (the layer itself carries the scroll offset). */
const scaled = (box: Box, scale: number): Box => ({
    top: box.top * scale,
    left: box.left * scale,
    width: box.width * scale,
    height: box.height * scale,
});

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
    /** This page's composition only: a theme change elsewhere in the document does not re-render the canvas. */
    const composition = useEditor((s) => pageView(s.doc, s.page));
    const page = useEditor((s) => s.page);
    const manifest = useEditor((s) => s.manifest);
    const selection = useEditor((s) => s.selection);
    const storeHover = useEditor((s) => s.hover);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const reveal = useEditor((s) => s.reveal);
    const outlineDrop = useOutlineDrop();
    /** A phone-sized editor: full-bleed preview, section actions in a bottom bar. */
    const narrow = !useMediaQuery("(min-width: 48rem)");

    const containerRef = useRef<HTMLDivElement | null>(null);
    const overlayRef = useRef<HTMLDivElement | null>(null);
    const layerRef = useRef<HTMLDivElement | null>(null);
    const [frameEl, setFrameEl] = useState<HTMLIFrameElement | null>(null);
    const [available, setAvailable] = useState({ width: 0, height: 0 });
    const [overlayHover, setOverlayHover] = useState<string | null>(null);
    const [lingering, setLingering] = useState<string | null>(null);
    const [drag, setDragState] = useState<DragStart | null>(null);
    const dragRef = useRef<DragStart | null>(null);
    const setDrag = (next: DragStart | null) => {
        dragRef.current = next;
        setDragState(next);
    };
    const dropRef = useRef<DropAt | null>(null);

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
    /** The formatted text being written in place (`<section id>:<field>`), reported by the frame. */
    const [writingKey, setWritingKey] = useState<string | null>(null);
    useEffect(() => store.frame.on("rich-editing", (message) => setWritingKey(message.key)), [store]);
    const scroll = view.scroll;
    const rtl = (view.locale ?? contentLocale) !== "en";

    useLayoutEffect(() => {
        const node = containerRef.current;
        if (!node) return;
        const measure = () => {
            const style = getComputedStyle(node);
            const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
            const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
            const next = { width: Math.max(0, node.clientWidth - padX), height: Math.max(0, node.clientHeight - padY) };
            setAvailable((current) => (current.width === next.width && current.height === next.height ? current : next));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const framed = device === "mobile" && !narrow;
    const placement = framed
        ? phonePlacement(available)
        : framePlacement(device, available, { phone: available.width, minDesktop: MIN_DESKTOP });
    const scale = placement.scale;
    const stage = { width: placement.width * scale, height: placement.height * scale };

    /** A phone has no scrollbar column: a desktop browser's would push the page aside and narrow it. */
    useEffect(() => {
        const apply = () => {
            const root = frameEl?.contentDocument?.documentElement;
            if (root) root.style.scrollbarWidth = device === "mobile" ? "none" : "";
        };
        apply();
        return store.frame.on("ready", apply);
    }, [device, frameEl, store]);

    /** The chrome layer follows the frame's scroll in the frame's own scroll event: a transform, no render. */
    useLayoutEffect(() => {
        const apply = () => {
            const { x, y } = scroll.get();
            if (layerRef.current) layerRef.current.style.transform = `translate3d(${-x * scale}px, ${-y * scale}px, 0)`;
        };
        apply();
        return scroll.subscribe(apply);
    }, [scroll, scale]);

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
        for (const [zone, list] of Object.entries(composition?.zones ?? {})) {
            list.forEach((section, index) => out.set(section.id, { zone, index, section }));
        }
        return out;
    }, [composition]);

    const rects = useMemo(() => new Map(view.sections.map((rect) => [rect.id, rect])), [view.sections]);

    /** Inline-editable texts and their limits, sent whenever they change. */
    const rulesKey = useMemo(() => {
        const out: TextRule[] = [];
        for (const { section } of sections.values()) {
            for (const field of manifest.sections[section.type]?.settings ?? []) {
                if (field.kind === "text" && field.inline && writable) {
                    out.push({ key: `${section.id}:${field.key}`, maxLength: Math.min(field.maxLength, 120) });
                }
            }
        }
        return JSON.stringify(out);
    }, [sections, manifest, writable]);
    useEffect(() => {
        if (view.ready) store.frame.send({ kind: "text-rules", rules: JSON.parse(rulesKey) as TextRule[] });
    }, [rulesKey, view.ready, store]);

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
            const current = (located.section.settings[field.key] as LocalizedText | null) ?? null;
            const fail = (reason: string) => {
                toast({ tone: "error", title: t("toast.textInvalid", { reason }) });
                /** Put the saved text back on the canvas (a patch, no server render). */
                store.frame.send({ kind: "patch", patch: { texts: [{ key: `${message.id}:${field.key}`, value: current }] } });
            };
            const checked = checkPlainText(message.value, { maxLength: Math.min(field.maxLength, 120) });
            if (!checked.ok) {
                fail(t(`issues.${checked.code}`, { max: checked.params?.max ?? field.maxLength, min: 0 }));
                return;
            }
            const locale = message.locale === "en" ? "en" : "fa";
            const next: LocalizedText = { ...(current ?? { fa: "" }), [locale]: checked.value };
            const reason = commands.setting(message.id, field.key, next, t("history.text", { name: nameOf(located.section) }));
            if (reason) fail(reasonText(reason));
        });
    }, [store, sections, manifest, commands, nameOf, reasonText, toast, t]);

    const zoneBoxes = (zone: string, without?: string): (Box | null)[] =>
        (composition?.zones[zone] ?? []).filter((s) => s.id !== without).map((s) => rects.get(s.id) ?? null);
    const zoneBoxesRef = useRef(zoneBoxes);
    useEffect(() => {
        zoneBoxesRef.current = zoneBoxes;
    });

    /** A section's box in layer pixels (frame-document coordinates × scale). */
    const layerBox = (id: string): Box | null => {
        const rect = rects.get(id);
        return rect ? scaled(rect, scale) : null;
    };

    /** Canvas drag: the toolbar's handle; the drop index follows the pointer over the zone's sections. */
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    );

    const onDragStart = (event: DragStartEvent) => {
        const id = (event.active.data.current as { id?: string } | undefined)?.id;
        const located = id ? sections.get(id) : undefined;
        if (!id || !located) return;
        const { x, y } = pointer(event.activatorEvent);
        dropRef.current = null;
        setDrag({ id, zone: located.zone, from: located.index, x, y });
        announce(
            t("dnd.pickedUp", {
                name: nameOf(located.section),
                position: located.index + 1,
                total: composition?.zones[located.zone]?.length ?? 0,
            }),
        );
    };
    const finish = (event: DragEndEvent | null) => {
        const current = dragRef.current;
        const target = dropRef.current;
        setDrag(null);
        dropRef.current = null;
        if (!current) return;
        const name = nameOf(sections.get(current.id)?.section ?? current.id);
        if (!event || !target || target.index === current.from) {
            announce(t("dnd.cancelled", { name }));
            return;
        }
        commands.moveTo(current.id, target.index, current.zone);
    };

    /**
     * After a structural change the boxes the frame last reported are stale until it reports again
     * (a server render can move a section far from where the optimistic order put it): the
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
     * it so the eye finds it. Re-checked on every report for a moment (a server render can move it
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
        const top = (rect.top - scroll.get().y) * scale;
        const offscreen = top + rect.height * scale < 24 || top > stage.height - 24;
        if (offscreen) store.frame.send({ kind: "scroll-to", id: pending.id });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- re-checked on each frame report only
    }, [view.sections, stale]);

    /**
     * While the merchant writes a formatted text in place, the canvas chrome steps back: no outline,
     * name chip, toolbar or "+" seams over the page. The caret is the only affordance; Esc or a click
     * outside brings the chrome back.
     */
    const writing = writingKey !== null && selection !== null && writingKey.startsWith(`${selection}:`);
    const hoverId = drag || stale || writing ? null : (overlayHover ?? storeHover ?? lingering);
    const selectedBox = selection && !stale && !writing ? layerBox(selection) : null;
    /** Which way the toolbar's arrows move the selection: sideways inside a row of side-by-side sections. */
    const selectionSteps = (() => {
        const located = selection ? sections.get(selection) : undefined;
        if (!located) return STACKED_STEPS;
        return moveSteps(zoneBoxes(located.zone), located.index, rtl);
    })();
    const hoverBox = hoverId && hoverId !== selection ? layerBox(hoverId) : null;
    const flashBox = flash && !stale ? layerBox(flash.id) : null;

    /** The outline's drag: dim the section and draw where it would land. */
    const outlineLine = (() => {
        if (!outlineDrop) return null;
        return flowSeam(zoneBoxes(outlineDrop.zone, outlineDrop.id), outlineDrop.index, rtl);
    })();
    /** While the gallery is open: the marker where the new section will land (the gallery sits beside the canvas). */
    const galleryPoint = ui.gallery.isOpen ? ui.gallery.payload : null;
    const insertMarker = (() => {
        if (!galleryPoint || stale) return null;
        const seam = flowSeam(zoneBoxes(galleryPoint.zone), galleryPoint.index, rtl);
        return seam ? { seam, frameY: seam.axis === "y" ? seam.y : seam.top } : null;
    })();
    /** Once per opening: bring the marker into view when it is off screen (e.g. "add to the end" from the outline). */
    const markerShown = useRef(0);
    const markerY = insertMarker?.frameY ?? null;
    useEffect(() => {
        if (!galleryPoint || markerY === null || markerShown.current === ui.gallery.session) return;
        markerShown.current = ui.gallery.session;
        const top = (markerY - scroll.get().y) * scale;
        /** A phone-sized editor's gallery is a bottom sheet over the lower half: the marker must sit above it. */
        const bottom = narrow ? stage.height * 0.45 : stage.height - 24;
        if (top >= 24 && top <= bottom) return;
        const list = composition?.zones[galleryPoint.zone] ?? [];
        const next = list[galleryPoint.index];
        const previous = list[galleryPoint.index - 1];
        if (next) store.frame.send({ kind: "scroll-to", id: next.id, seam: "before" });
        else if (previous) store.frame.send({ kind: "scroll-to", id: previous.id, seam: "after" });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per gallery opening, when the marker is first known
    }, [galleryPoint, markerY, ui.gallery.session]);
    const dimmedId = drag?.id ?? outlineDrop?.id ?? null;
    const dimmedBox = dimmedId ? layerBox(dimmedId) : null;

    const slotsFor = (id: string | null) => {
        if (!id || !writable) return [];
        const located = sections.get(id);
        if (!located) return [];
        const zone = pageDefinitionOf(manifest, page)?.zones.find((z) => z.key === located.zone);
        if (!zone || zone.locked || zone.accepts.length === 0) return [];
        const boxes = zoneBoxes(located.zone);
        return [located.index, located.index + 1].flatMap((index) => {
            const seam = flowSeam(boxes, index, rtl);
            return seam ? [{ key: `${located.zone}:${index}`, zone: located.zone, index, seam }] : [];
        });
    };
    const slots =
        drag || galleryPoint || writing
            ? []
            : [...slotsFor(selection), ...slotsFor(hoverId)].filter(
                  (slot, index, all) => all.findIndex((other) => other.key === slot.key) === index,
              );

    const veils = [...sections.values()].flatMap(({ section }) => {
        const hiddenHere = section.hidden?.[device] === true;
        if (!hiddenHere) return [];
        const box = layerBox(section.id);
        if (!box) return [];
        const both = section.hidden?.mobile && section.hidden?.desktop;
        return [{ id: section.id, box, label: t(`canvas.hiddenOn.${both ? "both" : device}`) }];
    });

    const footerRect = view.locked.find((rect) => rect.zone === "footer");
    const footerBox = footerRect ? scaled(footerRect, scale) : null;

    return (
        <DndContext
            sensors={sensors}
            autoScroll={false}
            onDragStart={onDragStart}
            onDragEnd={finish}
            onDragCancel={() => finish(null)}
            accessibility={{ announcements: QUIET, screenReaderInstructions: { draggable: t("dnd.instructions") } }}
        >
            <div
                ref={containerRef}
                className={cn(
                    "relative min-h-0 min-w-0 flex-1 overflow-hidden bg-muted",
                    narrow ? "p-0" : framed ? "px-4 py-6" : "p-3",
                )}
                data-tour="select"
            >
                <div
                    className={cn("cmp-stage-enter relative mx-auto w-fit", framed && "cmp-phone")}
                    style={framed ? ({ "--phone-scale": scale } as CSSProperties) : undefined}
                    data-device={device}
                >
                    {framed ? <PhoneTop rtl={rtl} /> : null}
                    <div
                        className={cn(
                            "relative overflow-hidden bg-surface",
                            framed && "cmp-phone-page",
                            !narrow && !framed && "rounded-card shadow-card-hover ring-1 ring-border",
                        )}
                        style={{ width: stage.width, height: stage.height }}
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
                                transform: scale === 1 ? undefined : `scale(${scale})`,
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
                            <div ref={layerRef} className="absolute inset-0 will-change-transform" data-testid="composer-layer">
                                {footerBox ? (
                                    <LockBadge
                                        zone="footer"
                                        top={footerBox.top + 6}
                                        style={edge(footerBox, "end", stage.width, rtl)}
                                        label={t("canvas.locked.footer")}
                                    />
                                ) : null}
                                {veils.map((veil) => (
                                    <div
                                        key={veil.id}
                                        className="cmp-veil absolute rounded-control"
                                        style={{
                                            top: veil.box.top,
                                            left: veil.box.left,
                                            width: veil.box.width,
                                            height: veil.box.height,
                                        }}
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
                                        style={{
                                            top: flashBox.top,
                                            left: flashBox.left,
                                            width: flashBox.width,
                                            height: flashBox.height,
                                        }}
                                    />
                                ) : null}
                                {hoverBox && hoverId ? (
                                    <Outline
                                        top={hoverBox.top}
                                        left={hoverBox.left}
                                        width={hoverBox.width}
                                        height={hoverBox.height}
                                        kind="hover"
                                        label={nameOf(sections.get(hoverId)?.section ?? hoverId)}
                                        stageWidth={stage.width}
                                        rtl={rtl}
                                        icon={iconOf(sections.get(hoverId)?.section.type)}
                                    />
                                ) : null}
                                {selectedBox && selection && !drag ? (
                                    <Outline
                                        top={selectedBox.top}
                                        left={selectedBox.left}
                                        width={selectedBox.width}
                                        height={selectedBox.height}
                                        kind="selected"
                                        label={nameOf(sections.get(selection)?.section ?? selection)}
                                        stageWidth={stage.width}
                                        rtl={rtl}
                                        icon={iconOf(sections.get(selection)?.section.type)}
                                    />
                                ) : null}
                                {slots.map((slot) => (
                                    <InsertSlot
                                        key={slot.key}
                                        seam={slot.seam}
                                        scale={scale}
                                        label={t("slot.addHere")}
                                        onEnter={() => setOverlayHover(hoverId)}
                                        onLeave={() => setOverlayHover(null)}
                                        onClick={() => ui.openGallery({ zone: slot.zone, index: slot.index })}
                                    />
                                ))}
                                {insertMarker ? (
                                    <div
                                        aria-hidden="true"
                                        className="pointer-events-none absolute top-0 z-10 motion-popover"
                                        style={seamStyle(insertMarker.seam, scale)}
                                        data-testid="composer-insert-marker"
                                        data-axis={insertMarker.seam.axis}
                                    >
                                        <div className="size-full rounded-pill bg-accent ring-4 ring-accent/20" />
                                        <div className="absolute inset-0 flex items-center justify-center">
                                            <span className="flex items-center gap-1 rounded-pill bg-accent px-2.5 py-1 text-caption font-bold whitespace-nowrap text-accent-foreground shadow-popover">
                                                <Plus aria-hidden="true" className="size-3.5" />
                                                {t("gallery.marker")}
                                            </span>
                                        </div>
                                    </div>
                                ) : null}
                                {outlineLine ? (
                                    <div
                                        className="absolute top-0 rounded-pill bg-accent transition-transform duration-100 ease-out"
                                        style={seamStyle(outlineLine, scale)}
                                        data-axis={outlineLine.axis}
                                        data-testid="composer-outline-drop-line"
                                    />
                                ) : null}
                            </div>
                            <HeaderBadge
                                scroll={scroll}
                                scale={scale}
                                stage={stage}
                                rtl={rtl}
                                label={t("canvas.locked.header")}
                            />
                            {selection && selectedBox && !drag && !narrow ? (
                                <FloatingToolbar
                                    key={selection}
                                    id={selection}
                                    box={selectedBox}
                                    scroll={scroll}
                                    scale={scale}
                                    stage={stage}
                                    rtl={rtl}
                                    steps={selectionSteps}
                                    onEnter={() => setOverlayHover(null)}
                                />
                            ) : null}
                            {drag ? (
                                <DragLayer
                                    start={drag}
                                    zoneBoxes={zoneBoxesRef}
                                    overlayRef={overlayRef}
                                    frame={frameEl}
                                    scroll={scroll}
                                    scale={scale}
                                    rtl={rtl}
                                    dropRef={dropRef}
                                    label={nameOf(sections.get(drag.id)?.section ?? drag.id)}
                                    icon={iconOf(sections.get(drag.id)?.section.type)}
                                />
                            ) : null}
                        </div>
                        {drag ? (
                            <div
                                className="absolute inset-0 z-30 cursor-grabbing"
                                onWheel={(event) => frameEl?.contentWindow?.scrollBy(0, event.deltaY)}
                            />
                        ) : null}
                    </div>
                    {framed ? <PhoneBottom /> : null}
                </div>
                {narrow && selection && !drag && !stale && !writing ? (
                    <SectionToolbar key={`docked-${selection}`} id={selection} docked />
                ) : null}
                {scale < 1 && !framed ? (
                    <p className="pointer-events-none absolute bottom-1 start-1/2 -translate-x-1/2 rtl:translate-x-1/2 rounded-pill bg-surface/90 px-2 text-caption text-muted-foreground">
                        {t("canvas.frameNote", { width: MIN_DESKTOP })}
                    </p>
                ) : null}
            </div>
            <RichBridge
                frame={frameEl}
                scale={scale}
                ready={view.ready}
                writable={writable}
                manifest={manifest}
                sections={sections}
            />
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

function LockBadge({ zone, top, style, label }: { zone: "header" | "footer"; top: number; style: CSSProperties; label: string }) {
    return (
        <span
            className="absolute flex items-center gap-1 rounded-pill bg-surface/90 px-2 py-0.5 text-caption text-muted-foreground shadow-xs ring-1 ring-border"
            style={{ top, ...style }}
            data-testid={`composer-locked-${zone}`}
        >
            <Lock aria-hidden="true" className="size-3" />
            {label}
        </span>
    );
}

/** The header's box in overlay pixels as a string key (re-renders only when it moves on screen). */
function useHeaderKey(scroll: FrameScroll, scale: number): string {
    const read = () => {
        const header = scroll.get().header;
        return header
            ? `${Math.round(header.bottom * scale)},${Math.round(header.left * scale)},${Math.round((header.right - header.left) * scale)}`
            : "";
    };
    return useSyncExternalStore(scroll.subscribe, read, read);
}

/**
 * The lock badge of the shop header, at its inline-END corner (the start holds the shop's logo).
 * The header is sticky, so the badge is placed in screen space from the header's own box, read in
 * the frame's scroll event; it re-renders only when the header moves on screen.
 */
function HeaderBadge({
    scroll,
    scale,
    stage,
    rtl,
    label,
}: {
    scroll: FrameScroll;
    scale: number;
    stage: { width: number; height: number };
    rtl: boolean;
    label: string;
}) {
    const key = useHeaderKey(scroll, scale);
    if (!key) return null;
    const [bottom, left, width] = key.split(",").map(Number) as [number, number, number];
    const top = bottom - 11;
    if (top < -30 || top > stage.height) return null;
    return <LockBadge zone="header" top={top} style={edge({ left, width }, "end", stage.width, rtl)} label={label} />;
}

/**
 * The selected section's toolbar: above the section when there is room, pinned inside its top
 * while it is on screen (never over the sticky header), hidden once it scrolled away. Placed with a
 * transform in the frame's scroll event; the toolbar itself does not re-render while scrolling.
 */
function FloatingToolbar({
    id,
    box,
    scroll,
    scale,
    stage,
    rtl,
    steps,
    onEnter,
}: {
    id: string;
    box: Box;
    scroll: FrameScroll;
    scale: number;
    stage: { width: number; height: number };
    rtl: boolean;
    steps: { previous: Step; next: Step };
    onEnter: () => void;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const { top, left, width, height } = box;
    useLayoutEffect(() => {
        const place = () => {
            const node = ref.current;
            if (!node) return;
            const snap = scroll.get();
            const onScreen = { top: top - snap.y * scale, left: left - snap.x * scale, width, height };
            const headerBottom = snap.header ? snap.header.bottom * scale : -Infinity;
            const raw = toolbarTop(onScreen, TOOLBAR_HEIGHT, stage.height);
            const at =
                raw !== null && raw < headerBottom + 4 && onScreen.top >= headerBottom - 4
                    ? Math.min(headerBottom + 8, onScreen.top + Math.max(8, onScreen.height - TOOLBAR_HEIGHT - 8))
                    : raw;
            if (at === null) node.style.visibility = "hidden";
            else {
                node.style.visibility = "";
                node.style.transform = `translate3d(0, ${at}px, 0)`;
            }
        };
        place();
        return scroll.subscribe(place);
    }, [scroll, scale, top, left, width, height, stage.height]);
    return (
        <div
            ref={ref}
            className="absolute top-0 z-20"
            style={{ ...edge({ left: left - scroll.get().x * scale, width }, "end", stage.width, rtl), visibility: "hidden" }}
            onPointerEnter={onEnter}
        >
            <SectionToolbar id={id} className="relative" previousStep={steps.previous} nextStep={steps.next} />
        </div>
    );
}

/**
 * The drag in progress on the canvas: the insertion line and the ghost following the pointer, and
 * the page scrolling under the pointer near the canvas's top or bottom edge. Its own state, so a
 * pointer move re-renders this layer only. The drop index it computes is shared through `dropRef`.
 */
function DragLayer({
    start,
    zoneBoxes,
    overlayRef,
    frame,
    scroll,
    scale,
    rtl,
    dropRef,
    label,
    icon,
}: {
    start: DragStart;
    zoneBoxes: RefObject<(zone: string, without?: string) => (Box | null)[]>;
    overlayRef: RefObject<HTMLDivElement | null>;
    frame: HTMLIFrameElement | null;
    scroll: FrameScroll;
    scale: number;
    rtl: boolean;
    dropRef: RefObject<DropAt | null>;
    label: string;
    icon: string | undefined;
}) {
    const pointerRef = useRef({ x: start.x, y: start.y });
    const [state, setState] = useState<{ x: number; y: number; target: DropAt | null; scrollX: number; scrollY: number }>({
        x: 0,
        y: 0,
        target: null,
        scrollX: 0,
        scrollY: 0,
    });

    const compute = useCallback(() => {
        const overlay = overlayRef.current?.getBoundingClientRect();
        if (!overlay) return;
        const snap = scroll.get();
        const x = pointerRef.current.x - overlay.left;
        const y = pointerRef.current.y - overlay.top;
        /** The pointer in frame-document pixels: the drop follows it on both axes (rows of side-by-side sections). */
        const target = flowDrop(zoneBoxes.current(start.zone, start.id), { x: x / scale + snap.x, y: y / scale + snap.y }, rtl, {
            inline: flowsInline(zoneBoxes.current(start.zone)),
        });
        dropRef.current = target;
        setState({ x, y, target, scrollX: snap.x, scrollY: snap.y });
    }, [overlayRef, scroll, zoneBoxes, start.zone, start.id, scale, rtl, dropRef]);

    useLayoutEffect(() => {
        compute();
        return scroll.subscribe(compute);
    }, [compute, scroll]);

    useDndMonitor({
        onDragMove(event) {
            pointerRef.current = { x: start.x + event.delta.x, y: start.y + event.delta.y };
            compute();
        },
    });

    /** While dragging near the canvas's top or bottom edge, the page scrolls under the pointer. */
    useEffect(() => {
        let raf = 0;
        const tick = () => {
            const overlay = overlayRef.current?.getBoundingClientRect();
            const win = frame?.contentWindow;
            if (overlay && win) {
                const step = autoScrollStep(pointerRef.current.y - overlay.top, overlay.height);
                if (step !== 0) win.scrollBy(0, step / scale);
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [frame, overlayRef, scale]);

    const seam = state.target?.seam ?? null;
    return (
        <>
            {seam ? (
                <div
                    className={cn(
                        "absolute top-0 rounded-pill transition-transform duration-100 ease-out",
                        state.target?.index === start.from ? "bg-muted-foreground/50" : "bg-accent",
                    )}
                    style={seamStyle(seam, scale, { x: state.scrollX, y: state.scrollY })}
                    data-axis={seam.axis}
                    data-testid="composer-drop-line"
                />
            ) : null}
            <span
                className="absolute top-0 flex items-center gap-2 rounded-tile bg-surface px-3 py-2 text-body-sm font-bold whitespace-nowrap text-foreground shadow-float ring-2 ring-accent"
                style={{ left: 0, transform: `translate3d(${state.x}px, ${state.y}px, 0) translate(-50%, -50%)` }}
                data-testid="composer-drag-ghost"
            >
                <SectionIcon name={icon} className="size-4 text-accent-ink" />
                {label}
            </span>
        </>
    );
}

/**
 * A hover / selection outline and its name chip, in layer pixels. Moves with a transform (size
 * changes snap), and is memoized on plain numbers so a render elsewhere leaves it alone.
 */
const Outline = memo(function Outline({
    top,
    left,
    width,
    height,
    kind,
    label,
    stageWidth,
    rtl,
    icon,
}: {
    top: number;
    left: number;
    width: number;
    height: number;
    kind: "hover" | "selected";
    label: string;
    stageWidth: number;
    rtl: boolean;
    icon: string | undefined;
}) {
    const chipTop = top >= 26 ? top - 24 : top + 4;
    return (
        <>
            <div
                className={cn(
                    "absolute top-0 rounded-control transition-transform duration-150 ease-out motion-reduce:transition-none",
                    kind === "selected" ? "ring-2 ring-accent" : "ring-1 ring-accent/70",
                )}
                style={{ left: 0, transform: `translate3d(${left}px, ${top}px, 0)`, width, height }}
                data-testid={kind === "selected" ? "composer-selection" : "composer-hover"}
            />
            <span
                className={cn(
                    "absolute flex h-5 items-center gap-1 rounded-control px-1.5 text-caption font-medium",
                    kind === "selected" ? "bg-accent text-accent-foreground" : "bg-accent-soft text-accent-ink",
                )}
                style={{ top: chipTop, ...edge({ left, width }, "start", stageWidth, rtl) }}
            >
                <SectionIcon name={icon} className="size-3" />
                {label}
            </span>
        </>
    );
});

/**
 * The "+" between two sections, on their seam: a horizontal hit strip between rows, a vertical
 * one between two side-by-side neighbours (so it never sits on a block's own content).
 */
function InsertSlot({
    seam,
    scale,
    label,
    onClick,
    onEnter,
    onLeave,
}: {
    seam: Seam;
    scale: number;
    label: string;
    onClick: () => void;
    onEnter: () => void;
    onLeave: () => void;
}) {
    const across = seam.axis === "y";
    const style: CSSProperties = across
        ? { top: seam.y * scale - 14, left: seam.left * scale, width: seam.width * scale, height: 28 }
        : { top: seam.top * scale, left: seam.x * scale - 14, width: 28, height: seam.height * scale };
    return (
        <div
            className="group/slot pointer-events-auto absolute flex items-center justify-center"
            style={style}
            onPointerEnter={onEnter}
            onPointerLeave={onLeave}
            data-tour="insert"
            data-axis={seam.axis}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "absolute rounded-pill bg-accent opacity-0 transition-opacity duration-150 group-hover/slot:opacity-100 group-focus-within/slot:opacity-100",
                    across ? "inset-x-0 top-1/2 h-0.5 -translate-y-1/2" : "inset-0 mx-auto w-0.5",
                )}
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
