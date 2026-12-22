"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { formatPercent } from "#/lib/format";
import { cn } from "#/lib/utils";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;
const WHEEL_STEP = 1.1;

interface MapZoomWrapperProps {
    children: ReactNode;
    className?: string;
}

interface DragState {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
}

/**
 * Wraps the regional map SVG with a contained zoom + pan widget. Zoom always anchors at the
 * container centre so the operator can predict where the next step lands — cursor-anchored
 * zoom drifted under rapid wheel input (the cursor's CSS-pixel position vs the inner element's
 * post-scale position don't agree during the transform animation, so successive ticks fought
 * each other). Pan handles the "navigate after zoom" case explicitly.
 *
 * Pan modes (Figma-style):
 *
 *   - **Hold space + left-drag** → grab cursor; click-and-drag moves the map.
 *   - **Middle-mouse drag** → same, without needing space.
 *
 * The wheel handler attaches with `passive: false` so `preventDefault()` traps mouse-wheel
 * zoom over the map and never propagates to the document scroll.
 */
export function MapZoomWrapper({ children, className }: MapZoomWrapperProps) {
    const t = useTranslations("OrdersMap");
    const locale = useLocale() as Locale;
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [spaceHeld, setSpaceHeld] = useState(false);
    const [dragging, setDragging] = useState(false);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<DragState | null>(null);

    /** Accepts a target zoom or an updater of the current one (the wheel handler uses the updater so it never closes over `zoom`). */
    const setBoundedZoom = useCallback((next: number | ((current: number) => number)) => {
        setZoom((current) => {
            const target = typeof next === "function" ? next(current) : next;
            const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
            /** Snap pan back to centre when fully zoomed out — nothing left to pan to. */
            if (clamped === 1) setPan({ x: 0, y: 0 });
            return clamped;
        });
    }, []);

    const resetAll = useCallback(() => {
        setZoom(1);
        setPan({ x: 0, y: 0 });
    }, []);

    /** Spacebar key tracker — global so the cursor changes anywhere over the wrapper. */
    useEffect(() => {
        const isEditable = (el: EventTarget | null) => {
            if (!(el instanceof HTMLElement)) return false;
            const tag = el.tagName;
            return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
        };
        const down = (e: KeyboardEvent) => {
            if (e.code === "Space" && !isEditable(e.target)) {
                e.preventDefault();
                setSpaceHeld(true);
            }
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === "Space") setSpaceHeld(false);
        };
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
        };
    }, []);

    /** Wheel zoom — bound natively (once) so `passive: false` works under React 19. */
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const handler = (e: WheelEvent) => {
            e.preventDefault();
            const direction = e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP;
            setBoundedZoom((current) => current * direction);
        };
        el.addEventListener("wheel", handler, { passive: false });
        return () => el.removeEventListener("wheel", handler);
    }, [setBoundedZoom]);

    const onPointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const wantsPan = e.button === 1 || (e.button === 0 && spaceHeld);
            if (!wantsPan) return;
            e.preventDefault();
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            dragRef.current = {
                pointerId: e.pointerId,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startPanX: pan.x,
                startPanY: pan.y,
            };
            setDragging(true);
        },
        [pan.x, pan.y, spaceHeld],
    );

    const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const dx = e.clientX - drag.startClientX;
        const dy = e.clientY - drag.startClientY;
        setPan({ x: drag.startPanX + dx, y: drag.startPanY + dy });
    }, []);

    const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
        dragRef.current = null;
        setDragging(false);
    }, []);

    /** Suppress middle-click auto-scroll cursor + paste-on-middle in some browsers. */
    const onAuxClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (e.button === 1) e.preventDefault();
    }, []);

    const pct = Math.round(zoom * 100);
    const canPan = spaceHeld || dragging;
    const cursor = dragging ? "grabbing" : canPan ? "grab" : "auto";

    return (
        <div
            className={cn("relative select-none overflow-hidden rounded-lg border bg-card", className)}
            ref={containerRef}
            style={{ cursor }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onAuxClick={onAuxClick}
        >
            {/** The eased transform smooths zoom steps; while dragging it is dropped so the map tracks the cursor 1:1 instead of trailing 150ms behind, and the layer is promoted so each move is a compositor-only transform rather than a re-raster of the map. */}
            <div
                className={cn(
                    "flex h-full w-full origin-center items-center justify-center [&>svg]:max-h-full [&>svg]:w-auto",
                    dragging ? "will-change-transform" : "transition-transform duration-150 ease-out",
                )}
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
                {children}
            </div>
            <div className="absolute end-2 top-2 flex items-center gap-1 rounded-md border bg-background/95 p-1 backdrop-blur">
                <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t("zoomOut")}
                    onClick={() => setBoundedZoom(zoom / ZOOM_STEP)}
                    // oxlint-disable-next-line raayti/disabled-says-why -- already at the smallest zoom
                    disabled={zoom <= MIN_ZOOM + 0.001}
                >
                    <Minus className="size-3.5" aria-hidden="true" />
                </IconButton>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-micro tabular-nums"
                    aria-label={t("zoomReset")}
                    title={t("zoomReset")}
                    onClick={resetAll}
                >
                    {formatPercent(pct, locale, 0)}
                </Button>
                <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t("zoomIn")}
                    onClick={() => setBoundedZoom(zoom * ZOOM_STEP)}
                    // oxlint-disable-next-line raayti/disabled-says-why -- already at the largest zoom
                    disabled={zoom >= MAX_ZOOM - 0.001}
                >
                    <Plus className="size-3.5" aria-hidden="true" />
                </IconButton>
            </div>
        </div>
    );
}
