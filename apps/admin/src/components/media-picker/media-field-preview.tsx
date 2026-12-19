"use client";

import { useTranslations } from "next-intl";
import { type ClipboardEvent, type DragEvent, type ReactNode, useState } from "react";

import type { MediaScope } from "#/components/media-library/library-model";
import { useUploadMedia } from "#/components/media-library/queries";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { Spinner } from "#/components/ui/spinner";
import { toast } from "#/components/ui/toast";
import { ImagePlus, Pencil, X } from "#/icons";
import { type MediaDisplaySize, variantUrl } from "#/lib/media-variants";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { MediaPicker } from "./media-picker";

/** The minimal media reference an inspector needs to render and round-trip a single image field. */
export interface MediaFieldValue {
    id: number;
    url: string;
}

interface MediaFieldPreviewProps {
    label: string;
    value: MediaFieldValue | null;
    onChange: (next: MediaFieldValue | null) => void;
    className?: string;
    /** Optional aspect override — defaults to a logo-friendly 32-tall rect. */
    aspectClassName?: string;
    /**
     * Exact CSS `aspect-ratio` for the preview box (e.g. `"1800 / 500"` for a banner). Takes the
     * place of the default height; pair with `fit="cover"` to preview artwork as it will be cropped.
     */
    aspectRatio?: string;
    /** Rendition picked on select. Defaults to `thumbnail` (logos, icons); artwork wants `large`. */
    previewSize?: MediaDisplaySize;
    /** `contain` (default) pads the image inside the box; `cover` fills it edge to edge. */
    fit?: "contain" | "cover";
    /** Keep the label for screen readers only, when a card title above already names the image. */
    hideLabel?: boolean;
    /** Where the picker opens (a folder or smart group); left out, where the operator looked last. */
    initialScope?: MediaScope;
    /**
     * `default`: the dashed box with the image inside and its buttons on it. `compact` (a sidebar's
     * featured image): a 64px drop zone while empty, the image with a quiet row of buttons under it
     * once set. `row`: one line, a thumbnail or a ghost «choose» button, for a secondary image.
     */
    variant?: "default" | "compact" | "row";
    /** `compact`: the empty zone's first line; `row`: the choose button. Defaults to «انتخاب تصویر». */
    emptyLabel?: string;
    /** `row`: the muted text before the choose button («از تصویر شاخص استفاده می‌شود»). */
    emptyHint?: ReactNode;
    /** `row`: the text beside the thumbnail once an image is set. */
    filledLabel?: ReactNode;
    /** `compact`: what sits at the start of the row under the image (the alt-text state). */
    footerStart?: ReactNode;
    disabled?: boolean;
}

/**
 * Inspector-side image field: a thumbnail + "Change" / "Remove" cluster. Tapping the empty state
 * (or "Change") opens a single-mode {@link MediaPicker} preloaded with the current value. The
 * picker emits an {@link AdminMedia}; we narrow it to `{ id, url }` so the inspector form stays
 * minimal — full media metadata lives in `/media`, not in every form draft.
 */
export function MediaFieldPreview({
    label,
    value,
    onChange,
    className,
    aspectClassName,
    aspectRatio,
    previewSize = "thumbnail",
    fit = "contain",
    hideLabel = false,
    initialScope,
    variant = "default",
    emptyLabel,
    emptyHint,
    filledLabel,
    footerStart,
    disabled = false,
}: MediaFieldPreviewProps) {
    const t = useTranslations("MediaPicker.field");
    const [pickerOpen, setPickerOpen] = useState(false);

    const handleSelect = (selection: AdminMedia | AdminMedia[]) => {
        if (Array.isArray(selection)) {
            const first = selection[0];
            if (first !== undefined) onChange({ id: first.id, url: variantUrl(first, previewSize) });
            return;
        }
        onChange({ id: selection.id, url: variantUrl(selection, previewSize) });
    };

    const handleRemove = () => onChange(null);

    const picker = (
        <MediaPicker
            open={pickerOpen}
            mode="single"
            accept="image"
            initialScope={initialScope}
            value={value?.id ?? null}
            onOpenChange={setPickerOpen}
            onSelect={handleSelect}
        />
    );
    const editButtons = disabled ? null : (
        <span className="flex shrink-0 items-center gap-0.5">
            <Button type="button" variant="ghost" size="xs" onClick={() => setPickerOpen(true)} data-testid="media-field-change">
                {t("change")}
            </Button>
            <Button type="button" variant="ghost" tone="danger" size="xs" onClick={handleRemove} data-testid="media-field-remove">
                {t("remove")}
            </Button>
        </span>
    );

    if (variant === "row") {
        return (
            <div className={cn("flex min-h-7 min-w-0 items-center gap-2 text-meta", className)} data-slot="media-field">
                <Label className="sr-only">{label}</Label>
                {value === null ? (
                    <>
                        {emptyHint === undefined ? null : (
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">{emptyHint}</span>
                        )}
                        {disabled ? null : (
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="ms-auto shrink-0"
                                onClick={() => setPickerOpen(true)}
                                data-testid="media-field-choose"
                            >
                                {emptyLabel ?? t("choose")}
                            </Button>
                        )}
                    </>
                ) : (
                    <>
                        {/* oxlint-disable-next-line nextjs/no-img-element -- media preview, no Next/Image loader configured */}
                        <img
                            src={value.url}
                            alt={t("previewAlt")}
                            className="h-[25px] w-12 shrink-0 rounded-sm object-cover ring-1 ring-sidebar-border"
                        />
                        <span className="min-w-0 flex-1 truncate text-foreground">{filledLabel}</span>
                        {editButtons}
                    </>
                )}
                {picker}
            </div>
        );
    }

    if (variant === "compact") {
        return (
            <div className={cn("flex flex-col", className)} data-slot="media-field">
                <Label className="sr-only">{label}</Label>
                {value === null ? (
                    <CompactDropZone
                        label={emptyLabel ?? t("choose")}
                        disabled={disabled}
                        onOpen={() => setPickerOpen(true)}
                        onUploaded={(media) => onChange({ id: media.id, url: variantUrl(media, previewSize) })}
                    />
                ) : (
                    <>
                        {/* oxlint-disable-next-line nextjs/no-img-element -- media preview, no Next/Image loader configured */}
                        <img
                            src={value.url}
                            alt={t("previewAlt")}
                            className={cn("w-full rounded-md object-cover ring-1 ring-sidebar-border", aspectClassName)}
                            style={{ aspectRatio: aspectRatio ?? "16 / 9" }}
                        />
                        <div className="mt-2 flex min-h-6 items-center justify-between gap-2 text-meta">
                            <span className="min-w-0 flex-1">{footerStart}</span>
                            {editButtons}
                        </div>
                    </>
                )}
                {picker}
            </div>
        );
    }

    return (
        <div className={cn("grid gap-2", className)}>
            <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
            <div
                className={cn(
                    "relative flex items-center justify-center overflow-hidden rounded-xl border border-input border-dashed bg-inset transition-colors hover:border-input-hover hover:bg-accent",
                    aspectClassName ?? (aspectRatio === undefined ? "h-32" : undefined),
                )}
                style={aspectRatio === undefined ? undefined : { aspectRatio }}
            >
                {value === null ? (
                    <button
                        type="button"
                        onClick={() => setPickerOpen(true)}
                        className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ImagePlus className="size-5" aria-hidden="true" />
                        <span className="text-xs">{t("choose")}</span>
                    </button>
                ) : (
                    <>
                        {/* oxlint-disable-next-line nextjs/no-img-element -- media preview, no Next/Image loader configured */}
                        <img
                            src={value.url}
                            alt={t("previewAlt")}
                            className={cn("h-full w-full", fit === "cover" ? "object-cover" : "object-contain p-2")}
                        />
                        <div className="absolute end-2 top-2 flex items-center gap-1">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setPickerOpen(true)}
                                className="h-7 gap-1 bg-background/80 px-2 text-xs backdrop-blur"
                            >
                                <Pencil className="size-3" aria-hidden="true" />
                                {t("change")}
                            </Button>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={handleRemove}
                                className="h-7 gap-1 bg-background/80 px-2 text-xs backdrop-blur"
                            >
                                <X className="size-3" aria-hidden="true" />
                                {t("remove")}
                            </Button>
                        </div>
                    </>
                )}
            </div>

            {picker}
        </div>
    );
}

/** The first image file of a drop or a paste, if any. */
function imageFileOf(list: FileList | null | undefined): File | null {
    return Array.from(list ?? []).find((file) => file.type.startsWith("image/")) ?? null;
}

/**
 * The compact variant's empty state: a 64px dashed zone that opens the picker on a click and
 * uploads an image dropped on it (or pasted while it has focus) straight into the library.
 */
function CompactDropZone({
    label,
    disabled,
    onOpen,
    onUploaded,
}: {
    label: string;
    disabled: boolean;
    onOpen: () => void;
    onUploaded: (media: AdminMedia) => void;
}) {
    const t = useTranslations("MediaPicker.field");
    const upload = useUploadMedia();
    const [over, setOver] = useState(false);
    const send = async (file: File | null) => {
        if (file === null || disabled || upload.isPending) return;
        try {
            onUploaded(await upload.mutateAsync({ file }));
        } catch {
            toast.add({ title: t("uploadFailed"), timeout: 5000, data: { tone: "error" } });
        }
    };
    const onDrop = (event: DragEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setOver(false);
        void send(imageFileOf(event.dataTransfer?.files));
    };
    const onPaste = (event: ClipboardEvent<HTMLButtonElement>) => {
        const file = imageFileOf(event.clipboardData?.files);
        if (file === null) return;
        event.preventDefault();
        void send(file);
    };
    return (
        <button
            type="button"
            disabled={disabled || upload.isPending}
            onClick={onOpen}
            onDragOver={(event) => {
                if (disabled) return;
                event.preventDefault();
                setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            onPaste={onPaste}
            data-testid="media-field-dropzone"
            data-over={over || undefined}
            className={cn(
                "flex h-16 w-full items-center gap-3 rounded-md border border-input border-dashed bg-field px-4 text-start outline-none",
                "transition-colors duration-150 hover:border-input-hover hover:duration-0 motion-reduce:transition-none",
                "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-not-allowed",
                over && "border-drag-indicator bg-drop-target",
            )}
        >
            {upload.isPending ? (
                <Spinner size="sm" className="text-muted-foreground" />
            ) : (
                <ImagePlus className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="flex min-w-0 flex-col">
                <span className="truncate text-muted-foreground text-ui">{upload.isPending ? t("uploading") : label}</span>
                <span className="truncate text-faint text-meta">{t("dropHint")}</span>
            </span>
        </button>
    );
}
