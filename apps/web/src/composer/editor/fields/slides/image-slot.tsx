"use client";

import { ImageOff, ImagePlus, Library, Trash2, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type DragEvent, useId, useRef, useState } from "react";

import { formatNumber } from "#/lib/format";

import { useEditorStore } from "../../state/context";
import { Button, cn, IconButton, Spinner } from "../../ui";

import { MediaLibrary } from "./library";
import { type UploadedImage, uploadImage, useMediaInfo } from "./media";
import { fileProblem } from "./model";

/**
 * One artwork slot of a slide (desktop or phone): a preview at the section's ratio that is also a
 * drop target, "replace" (file picker), "media library" (inline picker) and, for the optional phone
 * image, "remove". Uploads go through the editor BFF into the media pipeline; the slot reports the
 * new media id and never writes the design itself.
 */
export function ImageSlot({
    label,
    hint,
    mediaId,
    aspect,
    disabled,
    onChange,
    onRemove,
    testId,
}: {
    label: string;
    hint?: string;
    mediaId: number | null;
    aspect: [number, number];
    disabled: boolean;
    onChange: (image: UploadedImage) => void;
    onRemove?: () => void;
    testId?: string;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const locale = useLocale();
    const store = useEditorStore();
    const info = useMediaInfo(mediaId);
    const input = useRef<HTMLInputElement>(null);
    const labelId = useId();
    const [busy, setBusy] = useState(false);
    const [over, setOver] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [libraryOpen, setLibraryOpen] = useState(false);

    const upload = async (file: File | undefined) => {
        if (!file || disabled) return;
        const problem = fileProblem(file);
        if (problem) {
            setError(t(problem === "type" ? "file_type" : "file_size", { name: file.name }));
            return;
        }
        setError(null);
        setBusy(true);
        const result = await uploadImage(store.api, file, locale);
        setBusy(false);
        if (result.ok) onChange(result.image);
        else setError(t("upload_failed", { name: file.name }));
    };

    const onDrop = (event: DragEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setOver(false);
        void upload(event.dataTransfer.files[0]);
    };

    const [w, h] = aspect;
    return (
        <div className="flex flex-col gap-1.5" data-testid={testId}>
            <span id={labelId} className="text-body-sm font-bold">
                {label}
            </span>
            <button
                type="button"
                aria-labelledby={labelId}
                aria-describedby={`${labelId}-hint`}
                disabled={disabled || busy}
                onClick={() => input.current?.click()}
                onDragOver={(event) => {
                    if (disabled || !event.dataTransfer.types.includes("Files")) return;
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                style={{ aspectRatio: `${w} / ${h}` }}
                className={cn(
                    "relative grid w-full place-items-center overflow-hidden rounded-control border border-dashed border-border-strong bg-muted",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed",
                    over && "border-accent bg-accent-soft",
                )}
            >
                {mediaId !== null && info ? (
                    /* oxlint-disable-next-line nextjs/no-img-element -- editor-only preview of the shop's own media URL at the section's ratio */
                    <img src={info.url} alt="" className="absolute inset-0 size-full object-cover" />
                ) : null}
                {mediaId !== null && !info ? (
                    <span className="flex items-center gap-1 text-caption text-muted-foreground">
                        <ImageOff aria-hidden="true" className="size-4" />
                        {t("missing_image")}
                    </span>
                ) : null}
                {mediaId === null ? (
                    <span className="flex flex-col items-center gap-1 p-3 text-center text-body-sm text-muted-foreground">
                        <ImagePlus aria-hidden="true" className="size-5" />
                        {t("add_hint")}
                    </span>
                ) : null}
                {over ? (
                    <span className="absolute inset-0 grid place-items-center bg-scrim text-body font-bold text-accent-foreground">
                        {t("drop_here")}
                    </span>
                ) : null}
                {busy ? (
                    <output className="absolute inset-0 grid place-items-center gap-1 bg-surface/80 text-body-sm">
                        <Spinner className="size-5" />
                        {t("uploading")}
                    </output>
                ) : null}
            </button>
            <p id={`${labelId}-hint`} className="text-caption text-muted-foreground">
                {t("recommended", { width: formatNumber(w, locale), height: formatNumber(h, locale) })}
                {hint ? ` · ${hint}` : null}
            </p>
            <div className="flex flex-wrap items-center gap-1">
                <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled || busy}
                    onClick={() => input.current?.click()}
                    iconStart={<Upload className="size-4" />}
                >
                    {mediaId === null ? t("add") : t("replace")}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled || busy}
                    onClick={() => setLibraryOpen((open) => !open)}
                    aria-expanded={libraryOpen}
                    iconStart={<Library className="size-4" />}
                >
                    {t("library")}
                </Button>
                {onRemove && mediaId !== null ? (
                    <IconButton label={t("remove_image")} size="sm" disabled={disabled} onClick={onRemove}>
                        <Trash2 className="size-4" />
                    </IconButton>
                ) : null}
            </div>
            <input
                ref={input}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                    void upload(event.target.files?.[0]);
                    event.target.value = "";
                }}
            />
            {error ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            {libraryOpen ? (
                <MediaLibrary
                    onClose={() => setLibraryOpen(false)}
                    onPick={(image) => {
                        setLibraryOpen(false);
                        onChange(image);
                    }}
                />
            ) : null}
        </div>
    );
}
