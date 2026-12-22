"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import {
    type PointerEvent as ReactPointerEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { IconButton } from "#/components/ui/button";
import { DialogContent, DialogDescription, DialogRoot, DialogTitle } from "#/components/ui/dialog";
import { ChevronEnd, ChevronStart, ImageIcon, Info, Minimize2, X, ZoomIn, ZoomOut } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import {
    fitSize,
    IDENTITY,
    maxScaleFor,
    panBy,
    pinchScale,
    type Point,
    type Size,
    stepIndex,
    swipeStep,
    toggleZoom,
    viewerKeyAction,
    wheelScale,
    type ZoomState,
    zoomAt,
    zoomStep,
} from "./zoom-model";

export interface ViewerItem {
    id: number;
    /** The original file: what the viewer zooms into. */
    src: string;
    /** A smaller rendition shown at once while the original loads (the `large` variant). */
    preview?: string | null;
    /** A thumbnail for the filmstrip (the `thumbnail` variant). */
    thumb?: string | null;
    alt: string | null;
    /** The visible name in the header (the file name, a title). */
    label: string;
    width?: number | null;
    height?: number | null;
}

export interface MediaViewerProps {
    open: boolean;
    items: readonly ViewerItem[];
    activeId: number;
    onActiveChange: (id: number) => void;
    onClose: () => void;
    /** The details column (facts, alt text, actions). Hidden behind «جزئیات» on small screens. */
    renderAside?: (item: ViewerItem, index: number) => ReactNode;
    /** A short badge beside the name («تصویر شاخص»). */
    renderBadge?: (item: ViewerItem, index: number) => ReactNode;
    /** Open with the details column showing on a phone too (e.g. «ویرایش متن جایگزین»). */
    initialAsideOpen?: boolean;
}

/** Typing and composite widgets keep their own keys. */
const KEY_IGNORE = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]';
/** Breathing room between the image and the stage edge at fit. */
const STAGE_GUTTER = 24;

/** The box the image fits into: the stage minus its gutter. */
function innerOf(box: Size): Size {
    return { width: Math.max(0, box.width - STAGE_GUTTER * 2), height: Math.max(0, box.height - STAGE_GUTTER * 2) };
}

/**
 * The admin's one image viewer (lightbox): a near-full-screen dialog with a zoomable, pannable stage,
 * previous / next, a filmstrip and an optional details column. The product gallery and the media
 * library's sheet both open it.
 *
 * - **Zoom** by wheel / trackpad (about the cursor), pinch (about the fingers), double-click or
 *   double-tap (fit ↔ actual pixels), the − / + buttons and keys; 0 or «اندازهٔ صفحه» fits again.
 *   Zoomed in, drag (or the arrow keys) pans; the image never leaves the stage.
 * - **Step** with the side buttons, ← / → in the reading direction (→ is "previous" in Persian),
 *   Home / End, a horizontal swipe at fit, or the filmstrip. Steps never wrap.
 * - The original loads over the `large` rendition, so the first frame is instant and zooming is sharp.
 * - Esc closes (Base UI); focus returns to the tile that opened it. The maths is `zoom-model.ts`.
 */
export function MediaViewer({
    open,
    items,
    activeId,
    onActiveChange,
    onClose,
    renderAside,
    renderBadge,
    initialAsideOpen = false,
}: MediaViewerProps) {
    const t = useTranslations("Media.viewer");
    const locale = useLocale() as Locale;
    const rtl = locale === "fa";
    const index = Math.max(
        0,
        items.findIndex((item) => item.id === activeId),
    );
    const item = items[index];
    const [asideOpen, setAsideOpen] = useState(initialAsideOpen);
    const stage = useStage();

    const step = useCallback(
        (delta: number) => {
            const next = items[stepIndex(index, delta, items.length)];
            if (next !== undefined && next.id !== activeId) onActiveChange(next.id);
        },
        [items, index, activeId, onActiveChange],
    );

    if (item === undefined) return null;
    const count = items.length;
    const canPrev = index > 0;
    const canNext = index < count - 1;

    return (
        <DialogRoot open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
            <DialogContent
                data-media-viewer=""
                hideClose
                className={cn(
                    "inset-0 m-0 h-dvh max-h-none w-screen max-w-none gap-0 overflow-hidden rounded-none border-0 p-0",
                    "sm:inset-3 sm:h-[calc(100dvh-1.5rem)] sm:w-[calc(100vw-1.5rem)] sm:rounded-xl sm:border",
                )}
                initialFocus={() => document.getElementById("media-viewer-stage")}
            >
                <header className="flex h-12 shrink-0 items-center gap-1 border-border border-b ps-4 pe-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                        <DialogTitle className="min-w-0 truncate font-semibold text-body" title={item.label}>
                            <bdi>{item.label}</bdi>
                        </DialogTitle>
                        {renderBadge?.(item, index)}
                        {count > 1 ? (
                            <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                                {t("position", { index: formatNumber(index + 1, locale), total: formatNumber(count, locale) })}
                            </span>
                        ) : null}
                    </div>
                    <DialogDescription className="sr-only">{t("instructions")}</DialogDescription>
                    <ZoomControls stage={stage} locale={locale} />
                    {renderAside !== undefined ? (
                        <IconButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-pressed={asideOpen}
                            aria-label={asideOpen ? t("hideDetails") : t("showDetails")}
                            onClick={() => setAsideOpen((value) => !value)}
                            className="lg:hidden"
                        >
                            <Info className="size-4" aria-hidden="true" />
                        </IconButton>
                    ) : null}
                    <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
                    <IconButton type="button" variant="ghost" size="sm" aria-label={t("close")} onClick={onClose}>
                        <X className="size-4" aria-hidden="true" />
                    </IconButton>
                </header>

                <div className="relative flex min-h-0 flex-1">
                    <div className="flex min-w-0 flex-1 flex-col">
                        <Stage
                            key={item.id}
                            item={item}
                            stage={stage}
                            rtl={rtl}
                            onStep={step}
                            onFirst={() => onActiveChange(items[0]?.id ?? activeId)}
                            onLast={() => onActiveChange(items[count - 1]?.id ?? activeId)}
                        >
                            {count > 1 ? (
                                <>
                                    <StepButton side="start" disabled={!canPrev} label={t("previous")} onClick={() => step(-1)} />
                                    <StepButton side="end" disabled={!canNext} label={t("next")} onClick={() => step(1)} />
                                </>
                            ) : null}
                        </Stage>
                        {count > 1 ? <Filmstrip items={items} activeId={item.id} onPick={onActiveChange} /> : null}
                    </div>
                    {renderAside !== undefined ? (
                        <aside
                            aria-label={t("details")}
                            className={cn(
                                "custom-scrollbar min-h-0 w-full shrink-0 flex-col overflow-y-auto border-border bg-dialog",
                                "max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-10 max-lg:max-h-[70%] max-lg:rounded-t-xl max-lg:border-t max-lg:shadow-modal",
                                "lg:flex lg:w-80 lg:border-s",
                                asideOpen ? "flex" : "hidden",
                            )}
                        >
                            {renderAside(item, index)}
                        </aside>
                    ) : null}
                </div>
            </DialogContent>
        </DialogRoot>
    );
}

interface StageHandle {
    zoom: ZoomState;
    setZoom: (next: ZoomState | ((current: ZoomState) => ZoomState)) => void;
    /** Live geometry the controls need: the stage box, the fitted image, the ceiling, the natural size. */
    geometry: { stage: Size; fitted: Size; max: number; natural: Size | null };
    setGeometry: (next: StageHandle["geometry"]) => void;
}

/** Zoom state shared by the header controls and the stage (one image at a time). */
function useStage(): StageHandle {
    const [zoom, setZoom] = useState<ZoomState>(IDENTITY);
    const [geometry, setGeometry] = useState<StageHandle["geometry"]>({
        stage: { width: 0, height: 0 },
        fitted: { width: 0, height: 0 },
        max: 4,
        natural: null,
    });
    return useMemo(() => ({ zoom, setZoom, geometry, setGeometry }), [zoom, geometry]);
}

function ZoomControls({ stage, locale }: { stage: StageHandle; locale: Locale }) {
    const t = useTranslations("Media.viewer");
    const { zoom, setZoom, geometry } = stage;
    /** The level reads in actual pixels (100% = one image pixel per CSS pixel), like a photo app. */
    const actual =
        geometry.natural === null || geometry.natural.width <= 0
            ? zoom.scale
            : (zoom.scale * geometry.fitted.width) / geometry.natural.width;
    const step = (direction: 1 | -1) =>
        setZoom((current) => zoomStep(current, direction, geometry.fitted, geometry.stage, geometry.max));
    return (
        <fieldset className="flex items-center gap-0.5 border-0 p-0" aria-label={t("zoomGroup")}>
            <IconButton
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("zoomOut")}
                title={t("zoomOut")}
                // oxlint-disable-next-line raayti/disabled-says-why -- already at the smallest zoom
                disabled={zoom.scale <= 1}
                onClick={() => step(-1)}
            >
                <ZoomOut className="size-4" aria-hidden="true" />
            </IconButton>
            <output
                aria-live="polite"
                className="hidden w-12 text-center text-meta text-muted-foreground tabular-nums sm:inline"
                title={t("zoomLevel")}
            >
                {formatNumber(Math.round(actual * 100), locale)}٪
            </output>
            <IconButton
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("zoomIn")}
                title={t("zoomIn")}
                // oxlint-disable-next-line raayti/disabled-says-why -- already at the largest zoom
                disabled={zoom.scale >= geometry.max}
                onClick={() => step(1)}
            >
                <ZoomIn className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("fit")}
                title={t("fit")}
                // oxlint-disable-next-line raayti/disabled-says-why -- the picture already fits
                disabled={zoom.scale === 1}
                onClick={() => setZoom(IDENTITY)}
            >
                <Minimize2 className="size-4" aria-hidden="true" />
            </IconButton>
        </fieldset>
    );
}

interface StageProps {
    item: ViewerItem;
    stage: StageHandle;
    rtl: boolean;
    onStep: (delta: number) => void;
    onFirst: () => void;
    onLast: () => void;
    children?: ReactNode;
}

interface Gesture {
    pointers: Map<number, Point>;
    /** Where a one-finger gesture started (swipe distance). */
    origin: Point | null;
    pinch: { distance: number; scale: number } | null;
    moved: boolean;
}

/**
 * The zoomable stage. Remounted per image (keyed), so a new image always opens at fit. Pointer
 * events cover mouse, pen and touch: one pointer pans (zoomed) or swipes (at fit), two pinch.
 */
function Stage({ item, stage, rtl, onStep, onFirst, onLast, children }: StageProps) {
    const t = useTranslations("Media.viewer");
    const ref = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<Size>({ width: 0, height: 0 });
    const [natural, setNatural] = useState<Size | null>(() =>
        item.width && item.height ? { width: item.width, height: item.height } : null,
    );
    const [originalLoaded, setOriginalLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [gesturing, setGesturing] = useState(false);
    const gesture = useRef<Gesture>({ pointers: new Map(), origin: null, pinch: null, moved: false });
    const { zoom, setZoom, setGeometry } = stage;

    const fitted = fitSize(natural, innerOf(box));
    const max = maxScaleFor(natural, fitted);

    /** The live geometry for listeners that outlive a render (wheel, keys, the resize re-clamp). */
    const latest = useRef({ fitted, box, max });
    useLayoutEffect(() => {
        latest.current = { fitted, box, max };
    });

    /** A new image opens at fit. */
    useLayoutEffect(() => {
        setZoom(IDENTITY);
    }, [setZoom]);

    useLayoutEffect(() => {
        const node = ref.current;
        if (node === null) return;
        const measure = () => setBox({ width: node.clientWidth, height: node.clientHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const f = fitSize(natural, innerOf(box));
        setGeometry({ stage: box, fitted: f, max: maxScaleFor(natural, f), natural });
    }, [box, natural, setGeometry]);

    /** Re-clamp when the stage resizes (rotating a phone, opening the details column). */
    useEffect(() => {
        const { fitted: f, box: b, max: m } = latest.current;
        setZoom((current) => (current.scale === 1 ? current : zoomAt(current, current.scale, { x: 0, y: 0 }, f, b, m)));
    }, [box, setZoom]);

    const pointFor = useCallback((clientX: number, clientY: number): Point => {
        const rect = ref.current?.getBoundingClientRect();
        if (rect === undefined) return { x: 0, y: 0 };
        return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
    }, []);

    /** Wheel zoom needs a non-passive listener (React's is passive, so it could not stop the page scroll). */
    useEffect(() => {
        const node = ref.current;
        if (node === null) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const point = pointFor(event.clientX, event.clientY);
            const { fitted: f, box: b, max: m } = latest.current;
            /** A trackpad's horizontal scroll pans a zoomed image instead of zooming. */
            if (!event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
                setZoom((current) => panBy(current, -event.deltaX, 0, f, b));
                return;
            }
            setZoom((current) => zoomAt(current, wheelScale(current.scale, event.deltaY, event.deltaMode), point, f, b, m));
        };
        node.addEventListener("wheel", onWheel, { passive: false });
        return () => node.removeEventListener("wheel", onWheel);
    }, [pointFor, setZoom]);

    /** Keys, in the capture phase: the dialog popup stops keydown before it reaches `window`. */
    const zoomedRef = useRef(false);
    useLayoutEffect(() => {
        zoomedRef.current = zoom.scale > 1;
    });
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.target instanceof HTMLElement && event.target.closest(KEY_IGNORE) !== null) return;
            const action = viewerKeyAction(event.key, { rtl, zoomed: zoomedRef.current });
            if (action === null) return;
            event.preventDefault();
            const { fitted: f, box: b, max: m } = latest.current;
            switch (action.type) {
                case "step":
                    onStep(action.delta);
                    break;
                case "first":
                    onFirst();
                    break;
                case "last":
                    onLast();
                    break;
                case "zoom":
                    setZoom((current) => zoomStep(current, action.direction, f, b, m));
                    break;
                case "reset":
                    setZoom(IDENTITY);
                    break;
                case "pan":
                    setZoom((current) => panBy(current, action.dx, action.dy, f, b));
                    break;
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [rtl, onStep, onFirst, onLast, setZoom]);

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || (event.target as HTMLElement).closest("button") !== null) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const g = gesture.current;
        g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (g.pointers.size === 1) {
            g.origin = { x: event.clientX, y: event.clientY };
            g.moved = false;
        }
        if (g.pointers.size === 2) {
            const [a, b] = [...g.pointers.values()] as [Point, Point];
            g.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale: zoom.scale };
        }
        setGesturing(true);
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const g = gesture.current;
        const previous = g.pointers.get(event.pointerId);
        if (previous === undefined) return;
        const current = { x: event.clientX, y: event.clientY };
        g.pointers.set(event.pointerId, current);
        if (g.pointers.size >= 2 && g.pinch !== null) {
            const [a, b] = [...g.pointers.values()] as [Point, Point];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = pointFor((a.x + b.x) / 2, (a.y + b.y) / 2);
            const nextScale = pinchScale(g.pinch.scale, g.pinch.distance, distance);
            g.moved = true;
            setZoom((state) => zoomAt(state, nextScale, mid, fitted, box, max));
            return;
        }
        if (g.origin !== null && Math.hypot(current.x - g.origin.x, current.y - g.origin.y) > 4) g.moved = true;
        if (zoom.scale > 1) setZoom((state) => panBy(state, current.x - previous.x, current.y - previous.y, fitted, box));
    };

    const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
        const g = gesture.current;
        if (!g.pointers.has(event.pointerId)) return;
        g.pointers.delete(event.pointerId);
        if (g.pointers.size < 2) g.pinch = null;
        if (g.pointers.size === 0) {
            setGesturing(false);
            if (g.origin !== null && zoom.scale === 1 && event.type === "pointerup") {
                const delta = swipeStep(event.clientX - g.origin.x, event.clientY - g.origin.y, rtl);
                if (delta !== null) onStep(delta);
            }
            g.origin = null;
        }
    };

    const preview = item.preview ?? item.src;
    const zoomed = zoom.scale > 1;
    const transform = `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`;

    return (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a gesture surface (wheel, pinch, drag, double-click) whose keyboard path is the viewer's key map and the zoom buttons
        <div
            ref={ref}
            id="media-viewer-stage"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a group with a role description names the image for screen readers; a fieldset would imply form controls
            role="group"
            aria-roledescription={t("stageRole")}
            aria-label={item.alt || item.label}
            tabIndex={-1}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDoubleClick={(event) => {
                if ((event.target as HTMLElement).closest("button") !== null) return;
                const point = pointFor(event.clientX, event.clientY);
                setZoom((state) => toggleZoom(state, point, natural, fitted, box, max));
            }}
            className={cn(
                "relative min-h-0 flex-1 touch-none select-none overflow-hidden outline-none",
                "bg-inset [background-image:repeating-conic-gradient(var(--color-border-subtle)_0_25%,transparent_0_50%)] [background-size:16px_16px]",
                zoomed ? (gesturing ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
            )}
        >
            {failed ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                    <ImageIcon className="size-8" aria-hidden="true" />
                    <p className="text-ui">{t("loadFailed")}</p>
                </div>
            ) : (
                <div
                    className={cn(
                        "absolute inset-0 m-auto will-change-transform",
                        !gesturing && "transition-transform duration-150 ease-out motion-reduce:transition-none",
                    )}
                    style={{
                        width: fitted.width,
                        height: fitted.height,
                        transform,
                    }}
                >
                    {/* oxlint-disable-next-line nextjs/no-img-element -- object-storage variant; next/image has no loader for the media bucket */}
                    <img
                        src={preview}
                        alt=""
                        draggable={false}
                        onLoad={(event) => {
                            if (natural !== null) return;
                            const img = event.currentTarget;
                            setNatural({ width: img.naturalWidth, height: img.naturalHeight });
                        }}
                        onError={() => (preview === item.src ? setFailed(true) : undefined)}
                        className={cn("absolute inset-0 size-full", originalLoaded && "invisible")}
                    />
                    {preview !== item.src ? (
                        /* oxlint-disable-next-line nextjs/no-img-element -- the original object-storage file; next/image has no loader for the media bucket */
                        <img
                            src={item.src}
                            alt={item.alt ?? ""}
                            draggable={false}
                            onLoad={(event) => {
                                const img = event.currentTarget;
                                setNatural({ width: img.naturalWidth, height: img.naturalHeight });
                                setOriginalLoaded(true);
                            }}
                            className={cn("absolute inset-0 size-full", !originalLoaded && "opacity-0")}
                        />
                    ) : null}
                </div>
            )}
            {children}
            {!zoomed ? (
                <p className="pointer-events-none absolute inset-x-0 bottom-3 hidden justify-center text-meta text-muted-foreground sm:flex">
                    <span className="rounded-full bg-dialog/95 px-2.5 py-1 shadow-xs">{t("hintZoom")}</span>
                </p>
            ) : null}
        </div>
    );
}

function StepButton({
    side,
    disabled,
    label,
    onClick,
}: {
    side: "start" | "end";
    disabled: boolean;
    label: string;
    onClick: () => void;
}) {
    const Icon = side === "start" ? ChevronStart : ChevronEnd;
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className={cn(
                "absolute top-1/2 z-[1] grid size-10 -translate-y-1/2 place-items-center rounded-full border border-border bg-dialog/95 text-foreground shadow-popover",
                "outline-none transition-opacity duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                "disabled:pointer-events-none disabled:opacity-0",
                side === "start" ? "start-3" : "end-3",
            )}
        >
            <Icon className="size-5" aria-hidden="true" />
        </button>
    );
}

/** Thumbnails of every image; the current one is fully opaque with a violet bar under it. */
function Filmstrip({
    items,
    activeId,
    onPick,
}: {
    items: readonly ViewerItem[];
    activeId: number;
    onPick: (id: number) => void;
}) {
    const t = useTranslations("Media.viewer");
    const locale = useLocale() as Locale;
    const listRef = useRef<HTMLOListElement>(null);
    useEffect(() => {
        const node = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
        node?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    }, [activeId]);
    return (
        <nav aria-label={t("filmstrip")} className="shrink-0 border-border border-t bg-dialog">
            <ol ref={listRef} className="custom-scrollbar flex gap-1.5 overflow-x-auto px-3 py-2">
                {items.map((entry, position) => {
                    const active = entry.id === activeId;
                    return (
                        <li key={entry.id} className="shrink-0">
                            <button
                                type="button"
                                aria-current={active ? "true" : undefined}
                                aria-label={t("goTo", { index: formatNumber(position + 1, locale) })}
                                onClick={() => onPick(entry.id)}
                                className={cn(
                                    "relative block size-14 overflow-hidden rounded-md border border-border-subtle bg-inset outline-none",
                                    "transition-opacity duration-150 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                                    active ? "opacity-100" : "opacity-55",
                                )}
                            >
                                {/* oxlint-disable-next-line nextjs/no-img-element -- object-storage thumbnail; next/image has no loader for the media bucket */}
                                <img
                                    src={entry.thumb ?? entry.preview ?? entry.src}
                                    alt=""
                                    loading="lazy"
                                    draggable={false}
                                    className="size-full object-cover"
                                />
                                <span
                                    aria-hidden="true"
                                    className={cn("absolute inset-x-0 bottom-0 h-0.5 bg-primary", active ? "block" : "hidden")}
                                />
                            </button>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
