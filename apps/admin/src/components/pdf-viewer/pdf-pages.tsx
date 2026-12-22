"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
    type KeyboardEvent,
    type PointerEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";

import { IconButton } from "#/components/ui/button";
import { FileText, Maximize2, Minimize2, MoveHorizontal, ZoomIn, ZoomOut } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import { cn } from "#/lib/utils";

import { pinchScale, type Point, type Size, wheelScale } from "../media-viewer/zoom-model";

import { type OpenedPdf, openPdf, PDF_UNITS } from "./pdf-document";
import {
    canvasDensity,
    clampScale,
    PDF_GAP,
    PDF_MAX_SCALE,
    PDF_MIN_SCALE,
    type PdfZoom,
    scaleOf,
    stepScale,
    toggleScale,
} from "./pdf-zoom";

/** About 60 MB of canvas a page: past it a close-up is drawn a little softer instead of failing on a phone. */
const PIXEL_BUDGET = 16_000_000;
/** The old drawing is stretched while a zoom is under way; the sharp one follows this long after it stops. */
const REDRAW_MS = 140;

export interface PdfViewerProps {
    /** An object URL (or same-origin URL) of the file. */
    url: string;
    /** Names the pages for screen readers. */
    title: string;
    /** Shown until the first page is measured. */
    placeholder: ReactNode;
    /** Shown when the file cannot be drawn here. */
    fallback: ReactNode;
    /** The first page is on screen, or the fallback is. Pass a stable function. */
    onDrawn?: () => void;
}

type Opened = { url: string; pdf: OpenedPdf | null };

/** The PDF viewer: every page on canvas, zoomed and panned in place. Load it through `PdfViewer` (`./index`). */
export function PdfPages({ url, title, placeholder, fallback, onDrawn }: PdfViewerProps) {
    const [result, setResult] = useState<Opened | null>(null);
    useEffect(() => {
        let current = true;
        const { opened, close } = openPdf(url);
        opened.then(
            (pdf) => current && setResult({ url, pdf }),
            () => current && setResult({ url, pdf: null }),
        );
        return () => {
            current = false;
            close();
        };
    }, [url]);

    const unreadable = result !== null && result.url === url && result.pdf === null;
    useEffect(() => {
        if (unreadable) onDrawn?.();
    }, [unreadable, onDrawn]);

    if (result === null || result.url !== url) return placeholder;
    if (result.pdf === null) return fallback;
    return <PdfStage key={url} pdf={result.pdf} title={title} onDrawn={onDrawn} />;
}

/** The point to hold still through a zoom: a page, and where on it, under a point of the screen. */
interface Anchor {
    page: HTMLElement;
    x: number;
    y: number;
    at: Point;
}

function PdfStage({ pdf, title, onDrawn }: { pdf: OpenedPdf; title: string; onDrawn: (() => void) | undefined }) {
    const t = useTranslations("PdfExport.viewer");
    const locale = useLocale() as Locale;
    const root = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLElement>(null);
    const anchor = useRef<Anchor | null>(null);
    const [pane, setPane] = useState<Size>({ width: 0, height: 0 });
    const [zoom, setZoom] = useState<PdfZoom>("width");
    const [page, setPage] = useState(1);
    const [grabbing, setGrabbing] = useState(false);
    const widest = pdf.pages.reduce((a, b) => (b.width > a.width ? b : a));
    const scale = scaleOf(zoom, widest, pane);
    /** What the gesture listeners read: several wheel ticks can land between two renders. */
    const live = useRef({ zoom, scale });

    useLayoutEffect(() => {
        live.current = { zoom, scale };
        const held = anchor.current;
        const node = scroller.current;
        anchor.current = null;
        if (held === null || node === null) return;
        const box = held.page.getBoundingClientRect();
        node.scrollLeft += box.left + held.x * box.width - held.at.x;
        node.scrollTop += box.top + held.y * box.height - held.at.y;
    }, [zoom, scale]);

    useLayoutEffect(() => {
        const node = scroller.current;
        if (node === null) return;
        const measure = () => setPane({ width: node.clientWidth, height: node.clientHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    /** Zooms about a point of the screen, or the middle of the pane. */
    const zoomTo = useCallback((next: PdfZoom, at?: Point) => {
        const node = scroller.current;
        if (node === null) return;
        const box = node.getBoundingClientRect();
        const point = at ?? { x: box.left + node.clientWidth / 2, y: box.top + node.clientHeight / 2 };
        const pages = [...node.querySelectorAll<HTMLElement>("[data-pdf-page]")];
        const under = pages.find((element) => element.getBoundingClientRect().bottom + PDF_GAP > point.y) ?? pages.at(-1);
        if (under !== undefined) {
            const rect = under.getBoundingClientRect();
            anchor.current = {
                page: under,
                x: (point.x - rect.left) / rect.width,
                y: (point.y - rect.top) / rect.height,
                at: point,
            };
        }
        const value = typeof next === "number" ? clampScale(next) : next;
        live.current = { zoom: value, scale: typeof value === "number" ? value : live.current.scale };
        setZoom(value);
    }, []);

    /** Ctrl / ⌘ + wheel (a trackpad pinch sends the same) and two fingers. Passive listeners could not stop the page's own zoom. */
    useEffect(() => {
        const node = scroller.current;
        if (node === null) return;
        let pinch: { distance: number; scale: number } | null = null;
        const spread = ([a, b]: TouchList | [Touch, Touch]) =>
            a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
        const onWheel = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            zoomTo(wheelScale(live.current.scale, event.deltaY, event.deltaMode), { x: event.clientX, y: event.clientY });
        };
        const onTouchStart = (event: TouchEvent) => {
            pinch = event.touches.length === 2 ? { distance: spread(event.touches), scale: live.current.scale } : null;
        };
        const onTouchMove = (event: TouchEvent) => {
            const [a, b] = event.touches;
            if (pinch === null || !a || !b) return;
            event.preventDefault();
            zoomTo(pinchScale(pinch.scale, pinch.distance, spread(event.touches)), {
                x: (a.clientX + b.clientX) / 2,
                y: (a.clientY + b.clientY) / 2,
            });
        };
        const onTouchEnd = () => {
            pinch = null;
        };
        node.addEventListener("wheel", onWheel, { passive: false });
        node.addEventListener("touchstart", onTouchStart, { passive: true });
        node.addEventListener("touchmove", onTouchMove, { passive: false });
        node.addEventListener("touchend", onTouchEnd);
        node.addEventListener("touchcancel", onTouchEnd);
        return () => {
            node.removeEventListener("wheel", onWheel);
            node.removeEventListener("touchstart", onTouchStart);
            node.removeEventListener("touchmove", onTouchMove);
            node.removeEventListener("touchend", onTouchEnd);
            node.removeEventListener("touchcancel", onTouchEnd);
        };
    }, [zoomTo]);

    /** A mouse drags the paper; a finger already scrolls it. */
    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        const node = event.currentTarget;
        const onScrollbar = event.nativeEvent.offsetX > node.clientWidth && event.target === node;
        if (event.pointerType !== "mouse" || event.button !== 0 || onScrollbar) return;
        node.setPointerCapture(event.pointerId);
        setGrabbing(true);
    };
    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        if (!grabbing) return;
        event.currentTarget.scrollLeft -= event.movementX;
        event.currentTarget.scrollTop -= event.movementY;
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.altKey) return;
        if (event.key === "+" || event.key === "=") zoomTo(stepScale(live.current.scale, 1));
        else if (event.key === "-") zoomTo(stepScale(live.current.scale, -1));
        else if (event.key === "0") zoomTo("width");
        else return;
        event.preventDefault();
    };

    /** The page across the middle of the pane. */
    const onScroll = () => {
        const node = scroller.current;
        if (node === null) return;
        const middle = node.getBoundingClientRect().top + node.clientHeight / 2;
        const index = [...node.querySelectorAll("[data-pdf-page]")].findIndex(
            (element) => element.getBoundingClientRect().bottom + PDF_GAP > middle,
        );
        setPage(index === -1 ? pdf.pages.length : index + 1);
    };

    const { full, canFull, toggleFull } = useFullscreen(root);
    const pages = pdf.pages.length;

    return (
        <div ref={root} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-inset">
            <section
                ref={scroller}
                dir="ltr"
                aria-label={title}
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must be reachable to scroll and zoom it from the keyboard
                tabIndex={0}
                data-testid="pdf-pages"
                className={cn(
                    "min-h-0 flex-1 touch-pan-x touch-pan-y select-none overflow-auto overscroll-contain [scrollbar-gutter:stable]",
                    "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    grabbing ? "cursor-grabbing" : "cursor-grab",
                )}
                onKeyDown={onKeyDown}
                onScroll={onScroll}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={() => setGrabbing(false)}
                onPointerCancel={() => setGrabbing(false)}
                onDoubleClick={(event) =>
                    zoomTo(toggleScale(live.current.zoom, live.current.scale), { x: event.clientX, y: event.clientY })
                }
            >
                <div
                    className="flex min-h-full w-max min-w-full flex-col items-center justify-center"
                    style={{ gap: PDF_GAP, padding: PDF_GAP, paddingBottom: PDF_GAP + 48 }}
                >
                    {pane.width === 0
                        ? null
                        : pdf.pages.map((size, index) => (
                              <PdfPage
                                  // oxlint-disable-next-line react/no-array-index-key -- pages of one file never move
                                  key={index}
                                  document={pdf.document}
                                  number={index + 1}
                                  width={size.width * scale}
                                  height={size.height * scale}
                                  scale={scale}
                                  onDrawn={index === 0 ? onDrawn : undefined}
                              />
                          ))}
                </div>
            </section>
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
                <div
                    role="toolbar"
                    aria-label={t("toolbar")}
                    className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
                >
                    {pages > 1 ? (
                        <>
                            <span className="px-2 text-meta text-muted-foreground tabular-nums">
                                {t("page", { page: formatNumber(page, locale), pages: formatNumber(pages, locale) })}
                            </span>
                            <ToolbarRule />
                        </>
                    ) : null}
                    <Tool label={t("zoomOut")} disabled={scale <= PDF_MIN_SCALE} onClick={() => zoomTo(stepScale(scale, -1))}>
                        <ZoomOut aria-hidden="true" />
                    </Tool>
                    <button
                        type="button"
                        title={t("actualSize")}
                        aria-label={`${formatPercent(scale * 100, locale, 0)} · ${t("actualSize")}`}
                        data-testid="pdf-scale"
                        className="h-7 min-w-12 rounded-md px-1 text-foreground text-meta tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => zoomTo(1)}
                    >
                        {formatPercent(scale * 100, locale, 0)}
                    </button>
                    <Tool label={t("zoomIn")} disabled={scale >= PDF_MAX_SCALE} onClick={() => zoomTo(stepScale(scale, 1))}>
                        <ZoomIn aria-hidden="true" />
                    </Tool>
                    <ToolbarRule />
                    <Tool label={t("fitWidth")} pressed={zoom === "width"} onClick={() => zoomTo("width")}>
                        <MoveHorizontal aria-hidden="true" />
                    </Tool>
                    <Tool label={t("fitPage")} pressed={zoom === "page"} onClick={() => zoomTo("page")}>
                        <FileText aria-hidden="true" />
                    </Tool>
                    {canFull ? (
                        <>
                            <ToolbarRule />
                            <Tool label={full ? t("exitFullscreen") : t("fullscreen")} onClick={toggleFull}>
                                {full ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                            </Tool>
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

function ToolbarRule() {
    return <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />;
}

/** `title`, not a tooltip: a tooltip is drawn outside the element that is full screen. */
function Tool({
    label,
    pressed,
    disabled,
    onClick,
    children,
}: {
    label: string;
    pressed?: boolean;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <IconButton
            size="sm"
            tooltip={false}
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            // oxlint-disable-next-line raayti/disabled-says-why -- only the zoom steps use it, at the smallest and largest zoom
            disabled={disabled}
            className="aria-pressed:bg-selected aria-pressed:text-link"
            onClick={onClick}
        >
            {children}
        </IconButton>
    );
}

/** One sheet of paper. Drawn once it is near the pane, off screen first, so a redraw never flashes white. */
function PdfPage({
    document,
    number,
    width,
    height,
    scale,
    onDrawn,
}: {
    document: PDFDocumentProxy;
    number: number;
    width: number;
    height: number;
    scale: number;
    onDrawn: (() => void) | undefined;
}) {
    const host = useRef<HTMLDivElement>(null);
    const [near, setNear] = useState(false);

    useEffect(() => {
        const node = host.current;
        if (node === null) return;
        const observer = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), {
            rootMargin: "600px",
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const node = host.current;
        if (node === null) return;
        if (!near) {
            node.replaceChildren();
            return;
        }
        let cancelled = false;
        let stop: () => void = () => undefined;
        const draw = async () => {
            const page = await document.getPage(number);
            if (cancelled) return;
            const density = canvasDensity({ width, height }, window.devicePixelRatio || 1, PIXEL_BUDGET);
            const viewport = page.getViewport({ scale: scale * PDF_UNITS * density });
            const canvas = window.document.createElement("canvas");
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            canvas.className = "block size-full";
            const task = page.render({ canvas, viewport });
            stop = () => task.cancel();
            await task.promise;
            if (cancelled) return;
            node.replaceChildren(canvas);
            onDrawn?.();
        };
        const timer = setTimeout(
            () =>
                void draw().catch(() => {
                    if (!cancelled) onDrawn?.();
                }),
            node.childElementCount === 0 ? 0 : REDRAW_MS,
        );
        return () => {
            cancelled = true;
            clearTimeout(timer);
            stop();
        };
    }, [document, number, width, height, scale, near, onDrawn]);

    return (
        <div
            ref={host}
            data-pdf-page={number}
            className="shrink-0 overflow-hidden bg-card shadow-md ring-1 ring-border"
            style={{ width, height }}
        />
    );
}

/** The browser's own full screen, where it has one for elements (an iPhone does not). */
function useFullscreen(target: React.RefObject<HTMLElement | null>) {
    const [full, setFull] = useState(false);
    useEffect(() => {
        const sync = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === target.current);
        document.addEventListener("fullscreenchange", sync);
        return () => document.removeEventListener("fullscreenchange", sync);
    }, [target]);
    const toggleFull = () => {
        const change = full ? document.exitFullscreen() : target.current?.requestFullscreen();
        change?.catch(() => undefined);
    };
    return { full, canFull: document.fullscreenEnabled === true, toggleFull };
}
