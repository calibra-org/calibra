"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { type DragEvent, type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Progress } from "#/components/ui/progress";
import { Slider } from "#/components/ui/slider";
import { toast } from "#/components/ui/toast";
import { UserAvatar } from "#/components/UserAvatar";
import { ImagePlus, Minus, Plus, Trash2 } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminProfile, useRemoveAvatar, useUploadAvatar } from "#/lib/queries/profile";
import { cn } from "#/lib/utils";

import {
    AVATAR_ACCEPT,
    AVATAR_MAX_ZOOM,
    AVATAR_MIN_ZOOM,
    AVATAR_OUTPUT_PX,
    avatarFileProblem,
    centredOffset,
    clampOffset,
    cropRect,
    type ImageSize,
    type Point,
    scaleFor,
    wheelZoom,
    zoomOffset,
} from "./avatar-crop";

/** Edge of the crop square on screen, in CSS px. */
const VIEWPORT = 256;

/** Arrow-key pan step in the crop square, in CSS px. */
const KEY_STEP = 8;

/** A picked, decoded photo waiting in the crop step. */
interface PickedPhoto {
    src: string;
    size: ImageSize;
}

/** Read a file into a data URL and decode it, so the crop step only opens for an image the browser can draw. */
function decodePhoto(file: File): Promise<PickedPhoto> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("error", () => reject(new Error("read")));
        reader.addEventListener("load", () => {
            const src = String(reader.result);
            const probe = new Image();
            probe.addEventListener("load", () =>
                resolve({ src, size: { width: probe.naturalWidth, height: probe.naturalHeight } }),
            );
            probe.addEventListener("error", () => reject(new Error("decode")));
            probe.src = src;
        });
        reader.readAsDataURL(file);
    });
}

/**
 * The profile photo block at the top of "Details": the current photo (or initials), Upload /
 * Change / Remove, and a drop target for dragging a photo in. A picked photo opens the square crop
 * step; saving uploads only the cropped square. The top bar picks the new photo up from the shared
 * profile query.
 */
export function AvatarField({ profile }: { profile: AdminProfile }) {
    const t = useTranslations("Profile.avatar");
    const input = useRef<HTMLInputElement>(null);
    const remove = useRemoveAvatar();
    const [picked, setPicked] = useState<PickedPhoto | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const hasPhoto = profile.avatar !== null;
    const email = profile.email ?? "";
    const name = profile.display_name ?? email;

    async function pick(file: File | undefined) {
        if (file === undefined) return;
        const problem = avatarFileProblem(file);
        if (problem !== null) {
            setError(t(`errors.${problem}`));
            return;
        }
        setError(null);
        try {
            setPicked(await decodePhoto(file));
        } catch {
            setError(t("errors.read"));
        }
    }

    function onDrop(event: DragEvent<HTMLDivElement>) {
        event.preventDefault();
        setDragging(false);
        void pick(event.dataTransfer.files[0]);
    }

    async function removePhoto() {
        setError(null);
        try {
            await remove.mutateAsync();
            toast.add({ title: t("removed"), timeout: 2500, data: { tone: "success" } });
        } catch (failure) {
            setError(proxyErrorMessage(failure) ?? t("errors.remove"));
        }
    }

    return (
        <div
            data-testid="avatar-field"
            data-dragging={dragging || undefined}
            onDragOver={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setDragging(true);
            }}
            onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setDragging(false);
            }}
            onDrop={onDrop}
            className={cn(
                "relative flex flex-wrap items-center gap-4 rounded-lg border border-transparent bg-inset p-3 transition-colors motion-reduce:transition-none",
                dragging && "border-drag-indicator border-dashed bg-drop-target",
            )}
        >
            <UserAvatar image={profile.avatar} displayName={name} email={email} px={56} className="size-14 text-heading" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-ui">{t("title")}</span>
                    <span className="text-muted-foreground text-meta">{dragging ? t("dropHere") : t("hint")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => input.current?.click()}
                        data-testid="avatar-upload"
                    >
                        <ImagePlus className="size-4" aria-hidden="true" />
                        {hasPhoto ? t("change") : t("upload")}
                    </Button>
                    {hasPhoto && (
                        <Button
                            type="button"
                            variant="ghost"
                            tone="danger"
                            size="sm"
                            onClick={() => void removePhoto()}
                            isLoading={remove.isPending}
                            disabled={remove.isPending}
                            data-testid="avatar-remove"
                        >
                            <Trash2 className="size-4" aria-hidden="true" />
                            {t("remove")}
                        </Button>
                    )}
                </div>
                {error !== null && (
                    <p role="alert" className="text-danger text-meta">
                        {error}
                    </p>
                )}
            </div>
            <input
                ref={input}
                type="file"
                accept={AVATAR_ACCEPT.join(",")}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                data-testid="avatar-input"
                onChange={(event) => {
                    void pick(event.target.files?.[0]);
                    event.target.value = "";
                }}
            />
            <OverlayTarget target={picked}>
                {(photo, { open }) => <AvatarCropDialog open={open} photo={photo} onClose={() => setPicked(null)} />}
            </OverlayTarget>
        </div>
    );
}

/** Encode the covered square of `image` to a {@link AVATAR_OUTPUT_PX}px WebP (PNG where WebP encoding is missing). */
function encodeCrop(image: HTMLImageElement, offset: Point, scale: number): Promise<{ blob: Blob; filename: string }> {
    return new Promise((resolve, reject) => {
        const canvas = document.createElement("canvas");
        canvas.width = AVATAR_OUTPUT_PX;
        canvas.height = AVATAR_OUTPUT_PX;
        const context = canvas.getContext("2d");
        if (context === null) {
            reject(new Error("canvas"));
            return;
        }
        context.imageSmoothingQuality = "high";
        const { sx, sy, size } = cropRect(offset, scale, VIEWPORT);
        context.drawImage(image, sx, sy, size, size, 0, 0, AVATAR_OUTPUT_PX, AVATAR_OUTPUT_PX);
        canvas.toBlob(
            (blob) => {
                if (blob === null) {
                    reject(new Error("encode"));
                    return;
                }
                resolve({ blob, filename: blob.type === "image/webp" ? "avatar.webp" : "avatar.png" });
            },
            "image/webp",
            0.92,
        );
    });
}

/**
 * The square crop step: drag (or arrow keys) to reposition, the slider (or − / +) to zoom, a round
 * guide showing what the avatar circle keeps. Save uploads with a progress bar; a failure keeps the
 * dialog open with the API's message.
 */
function AvatarCropDialog({ open, photo, onClose }: { open: boolean; photo: PickedPhoto; onClose: () => void }) {
    const t = useTranslations("Profile.avatar");
    const upload = useUploadAvatar();
    const image = useRef<HTMLImageElement>(null);
    const area = useRef<HTMLDivElement>(null);
    /** Active pointers on the crop square: one drags, two pinch. */
    const pointers = useRef(new Map<number, Point>());
    const gesture = useRef<{ start: Point; origin: Point; distance: number; zoom: number } | null>(null);
    const [zoom, setZoom] = useState(AVATAR_MIN_ZOOM);
    const [dragging, setDragging] = useState(false);
    const scale = scaleFor(photo.size, VIEWPORT, zoom);
    const [offset, setOffset] = useState<Point>(() => centredOffset(photo.size, scale, VIEWPORT));
    const [progress, setProgress] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const saving = upload.isPending;
    /** The latest zoom / offset for the native wheel listener and the frame-coalesced moves. */
    const live = useRef({ zoom, offset });
    useLayoutEffect(() => {
        live.current = { zoom, offset };
    }, [zoom, offset]);
    const frame = useRef<number | null>(null);
    const queued = useRef<{ zoom: number; offset: Point } | null>(null);

    /** Applies at most one view change per animation frame, so a fast drag never queues renders. */
    function schedule(next: { zoom: number; offset: Point }) {
        queued.current = next;
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => {
            frame.current = null;
            const view = queued.current;
            queued.current = null;
            if (view === null) return;
            setZoom(view.zoom);
            setOffset(view.offset);
        });
    }
    useEffect(
        () => () => {
            if (frame.current !== null) cancelAnimationFrame(frame.current);
        },
        [],
    );

    /** The view after zooming to `next` around `anchor` (viewport px), from the latest view. */
    function zoomedView(next: number, anchor?: Point, from = queued.current ?? live.current) {
        const bounded = Math.min(AVATAR_MAX_ZOOM, Math.max(AVATAR_MIN_ZOOM, next));
        const fromScale = scaleFor(photo.size, VIEWPORT, from.zoom);
        const toScale = scaleFor(photo.size, VIEWPORT, bounded);
        return { zoom: bounded, offset: zoomOffset(from.offset, photo.size, fromScale, toScale, VIEWPORT, anchor) };
    }

    function applyZoom(next: number, anchor?: Point) {
        schedule(zoomedView(next, anchor));
    }

    function pan(by: Point) {
        setOffset((current) => clampOffset({ x: current.x + by.x, y: current.y + by.y }, photo.size, scale, VIEWPORT));
    }

    /** A point in the crop square's own pixels (it is laid out LTR, like the offset). */
    function local(point: Point): Point {
        const rect = area.current?.getBoundingClientRect();
        return rect === undefined ? point : { x: point.x - rect.left, y: point.y - rect.top };
    }

    /** Wheel and trackpad pinch zoom around the cursor; a native non-passive listener so the dialog never scrolls. */
    useEffect(() => {
        const node = area.current;
        if (node === null) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const view = queued.current ?? live.current;
            const next = wheelZoom(view.zoom, event.deltaY * (event.ctrlKey ? 4 : 1), AVATAR_MIN_ZOOM, AVATAR_MAX_ZOOM);
            const rect = node.getBoundingClientRect();
            schedule(zoomedView(next, { x: event.clientX - rect.left, y: event.clientY - rect.top }, view));
        };
        node.addEventListener("wheel", onWheel, { passive: false });
        return () => node.removeEventListener("wheel", onWheel);
    });

    /** Starts (or restarts, when a second finger lands) the gesture from the current view. */
    function beginGesture() {
        const points = [...pointers.current.values()];
        const view = queued.current ?? live.current;
        const [a, b] = points;
        if (a === undefined) {
            gesture.current = null;
            return;
        }
        const start = b === undefined ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const distance = b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
        gesture.current = { start, origin: view.offset, distance, zoom: view.zoom };
    }

    function onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        setDragging(true);
        beginGesture();
    }

    function onPointerMove(event: PointerEvent<HTMLDivElement>) {
        if (!pointers.current.has(event.pointerId)) return;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const active = gesture.current;
        if (active === null) return;
        const [a, b] = [...pointers.current.values()];
        if (a === undefined) return;
        if (b === undefined) {
            const scaleNow = scaleFor(photo.size, VIEWPORT, active.zoom);
            const offsetNow = clampOffset(
                { x: active.origin.x + a.x - active.start.x, y: active.origin.y + a.y - active.start.y },
                photo.size,
                scaleNow,
                VIEWPORT,
            );
            schedule({ zoom: active.zoom, offset: offsetNow });
            return;
        }
        /** Pinch: zoom by the finger spread around the midpoint, and follow the midpoint as it moves. */
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ratio = active.distance > 0 ? Math.hypot(a.x - b.x, a.y - b.y) / active.distance : 1;
        const zoomed = zoomedView(active.zoom * ratio, local(active.start), { zoom: active.zoom, offset: active.origin });
        const moved = clampOffset(
            { x: zoomed.offset.x + mid.x - active.start.x, y: zoomed.offset.y + mid.y - active.start.y },
            photo.size,
            scaleFor(photo.size, VIEWPORT, zoomed.zoom),
            VIEWPORT,
        );
        schedule({ zoom: zoomed.zoom, offset: moved });
    }

    function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size === 0) setDragging(false);
        beginGesture();
    }

    /** Double-click / double-tap: back to the whole photo, centred. */
    function reset() {
        const fitted = scaleFor(photo.size, VIEWPORT, AVATAR_MIN_ZOOM);
        schedule({ zoom: AVATAR_MIN_ZOOM, offset: centredOffset(photo.size, fitted, VIEWPORT) });
    }

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const moves: Record<string, Point> = {
            ArrowLeft: { x: KEY_STEP, y: 0 },
            ArrowRight: { x: -KEY_STEP, y: 0 },
            ArrowUp: { x: 0, y: KEY_STEP },
            ArrowDown: { x: 0, y: -KEY_STEP },
        };
        const move = moves[event.key];
        if (move !== undefined) {
            event.preventDefault();
            pan(move);
        } else if (event.key === "+" || event.key === "=") {
            event.preventDefault();
            applyZoom(zoom + 0.1);
        } else if (event.key === "-") {
            event.preventDefault();
            applyZoom(zoom - 0.1);
        }
    }

    async function save() {
        if (image.current === null) return;
        setError(null);
        setProgress(0);
        try {
            const { blob, filename } = await encodeCrop(image.current, offset, scale);
            await upload.mutateAsync({ file: blob, filename, onProgress: setProgress });
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            onClose();
        } catch (failure) {
            setProgress(null);
            setError(proxyErrorMessage(failure) ?? t("errors.upload"));
        }
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => (next || saving ? undefined : onClose())}
            title={t("cropTitle")}
            description={t("cropDescription")}
            size="sm"
            footer={
                <>
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        type="button"
                        onClick={() => void save()}
                        isLoading={saving}
                        disabled={saving}
                        data-testid="avatar-crop-save"
                    >
                        {t("save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col items-center gap-4">
                {/** The square is laid out left-to-right in both directions: the offset is physical pixels. */}
                {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a 2-D drag surface has no native element; `role="application"` hands arrow / plus / minus keys to it, so it must be focusable and own pointer + key handlers */}
                <div
                    dir="ltr"
                    role="application"
                    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the `role="application"` drag surface takes arrow / plus / minus keys, so it must be focusable
                    tabIndex={0}
                    aria-label={t("cropArea")}
                    data-testid="avatar-crop-area"
                    ref={area}
                    data-dragging={dragging || undefined}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerEnd}
                    onPointerCancel={onPointerEnd}
                    onLostPointerCapture={onPointerEnd}
                    onDoubleClick={reset}
                    onKeyDown={onKeyDown}
                    className="relative cursor-grab touch-none select-none overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring data-[dragging]:cursor-grabbing"
                    style={{ width: VIEWPORT, height: VIEWPORT }}
                >
                    {/* oxlint-disable-next-line nextjs/no-img-element -- a local data URL being cropped on a canvas; next/image cannot load or optimise it */}
                    <img
                        ref={image}
                        src={photo.src}
                        alt=""
                        draggable={false}
                        className="pointer-events-none absolute start-0 top-0 max-w-none select-none"
                        style={{
                            width: photo.size.width * scale,
                            height: photo.size.height * scale,
                            transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
                            willChange: "transform",
                        }}
                    />
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_hsl(var(--scrim))] ring-2 ring-on-scrim-edge"
                    />
                </div>
                <div className="flex w-full items-center gap-3" dir="ltr">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("zoomOut")}
                        onClick={() => applyZoom(zoom - 0.25)}
                        // oxlint-disable-next-line raayti/disabled-says-why -- already at the smallest zoom, or saving
                        disabled={zoom <= AVATAR_MIN_ZOOM || saving}
                    >
                        <Minus className="size-4" aria-hidden="true" />
                    </Button>
                    <Slider
                        aria-label={t("zoom")}
                        min={AVATAR_MIN_ZOOM}
                        max={AVATAR_MAX_ZOOM}
                        step={0.01}
                        value={[zoom]}
                        onValueChange={([next]) => applyZoom(next ?? zoom)}
                        disabled={saving}
                    />
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("zoomIn")}
                        onClick={() => applyZoom(zoom + 0.25)}
                        // oxlint-disable-next-line raayti/disabled-says-why -- already at the largest zoom, or saving
                        disabled={zoom >= AVATAR_MAX_ZOOM || saving}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                    </Button>
                </div>
                {progress !== null && (
                    <div className="flex w-full flex-col gap-1" data-testid="avatar-progress">
                        <Progress value={progress} aria-label={t("uploading", { percent: progress })} />
                        <span className="text-muted-foreground text-meta">{t("uploading", { percent: progress })}</span>
                    </div>
                )}
                {error !== null && (
                    <p role="alert" className="w-full text-danger text-meta">
                        {error}
                    </p>
                )}
            </div>
        </Dialog>
    );
}
