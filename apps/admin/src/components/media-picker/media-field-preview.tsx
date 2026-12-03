"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import type { MediaScope } from "#/components/media-library/library-model";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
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

            <MediaPicker
                open={pickerOpen}
                mode="single"
                accept="image"
                initialScope={initialScope}
                value={value?.id ?? null}
                onOpenChange={setPickerOpen}
                onSelect={handleSelect}
            />
        </div>
    );
}
