"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { type DragEvent, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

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
                "relative flex flex-wrap items-center gap-4 rounded-lg border border-transparent bg-muted/50 p-3 transition-colors motion-reduce:transition-none",
                dragging && "border-ring border-dashed bg-selected",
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
    const drag = useRef<{ pointer: number; start: Point; origin: Point } | null>(null);
    const [zoom, setZoom] = useState(AVATAR_MIN_ZOOM);
    const scale = scaleFor(photo.size, VIEWPORT, zoom);
    const [offset, setOffset] = useState<Point>(() => centredOffset(photo.size, scale, VIEWPORT));
    const [progress, setProgress] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const saving = upload.isPending;

    function applyZoom(next: number) {
        const bounded = Math.min(AVATAR_MAX_ZOOM, Math.max(AVATAR_MIN_ZOOM, next));
        setOffset((current) => zoomOffset(current, photo.size, scale, scaleFor(photo.size, VIEWPORT, bounded), VIEWPORT));
        setZoom(bounded);
    }

    function pan(by: Point) {
        setOffset((current) => clampOffset({ x: current.x + by.x, y: current.y + by.y }, photo.size, scale, VIEWPORT));
    }

    function onPointerDown(event: PointerEvent<HTMLDivElement>) {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: offset };
    }

    function onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const active = drag.current;
        if (active === null || active.pointer !== event.pointerId) return;
        setOffset(
            clampOffset(
                { x: active.origin.x + event.clientX - active.start.x, y: active.origin.y + event.clientY - active.start.y },
                photo.size,
                scale,
                VIEWPORT,
            ),
        );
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
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={() => {
                        drag.current = null;
                    }}
                    onPointerCancel={() => {
                        drag.current = null;
                    }}
                    onKeyDown={onKeyDown}
                    className="relative cursor-grab touch-none overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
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
                            transform: `translate(${offset.x}px, ${offset.y}px)`,
                        }}
                    />
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgb(0_0_0/0.45)] ring-2 ring-white/80"
                    />
                </div>
                <div className="flex w-full items-center gap-3" dir="ltr">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("zoomOut")}
                        onClick={() => applyZoom(zoom - 0.25)}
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
