"use client";

import type { ImageField, MediaRef } from "@calibra/composer";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { type DragEvent, useId, useState } from "react";

import type { FieldControlProps } from "../registries";
import { useEditor, useEditorStore } from "../state/context";
import { buttonClasses, cn, Spinner } from "../ui";

import { FieldShell, fieldId } from "./kit";

/**
 * An image: drop a file or pick one; it goes through the shop's media pipeline (object storage,
 * the editor BFF's `POST /api/editor/media`, attributed to the editor) and the section keeps only
 * the media id. The server checks the id belongs to this shop on every save.
 */
interface Uploaded {
    id: number;
    url: string;
}

/** Uploads one file through the editor BFF (multipart: the JSON client does not carry files). */
export async function uploadMedia(tabId: string, file: File): Promise<Uploaded | null> {
    const body = new FormData();
    body.append("file", file);
    try {
        const res = await fetch("/api/editor/media", {
            method: "POST",
            body,
            credentials: "same-origin",
            headers: { "x-composer": "1", "x-composer-tab": tabId },
        });
        if (!res.ok) return null;
        const payload = (await res.json()) as { data?: { id?: number; url?: string } };
        return typeof payload.data?.id === "number" && typeof payload.data.url === "string"
            ? { id: payload.data.id, url: payload.data.url }
            : null;
    } catch {
        return null;
    }
}

export function ImageControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<MediaRef | null>) {
    const t = useTranslations("composer.editor.fields");
    const store = useEditorStore();
    const definition = field as ImageField;
    const id = fieldId(sectionId, field);
    const inputId = useId();
    const refs = useEditor((s) => s.refs);
    const [uploaded, setUploaded] = useState<Map<number, string>>(new Map());
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [over, setOver] = useState(false);
    const url = value ? (refs.media[String(value.media_id)]?.url ?? uploaded.get(value.media_id) ?? null) : null;
    const [width, height] = definition.aspect.desktop;

    const upload = async (file: File | undefined) => {
        if (!file || disabled) return;
        setBusy(true);
        setFailed(false);
        const result = await uploadMedia(store.api.tabId, file);
        setBusy(false);
        if (!result) {
            setFailed(true);
            return;
        }
        setUploaded((current) => new Map(current).set(result.id, result.url));
        onChange({ media_id: result.id });
    };

    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setOver(false);
        void upload(event.dataTransfer.files[0]);
    };

    return (
        <FieldShell
            id={id}
            field={field}
            as="heading"
            error={failed ? t("imageFailed") : null}
            hint={t("imageSize", { width, height })}
        >
            <div
                onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                className={cn(
                    "relative grid min-h-28 place-items-center overflow-hidden rounded-tile border border-dashed border-border bg-muted transition-colors",
                    over && "border-accent bg-accent-soft/60",
                )}
                style={{ aspectRatio: `${width} / ${height}` }}
            >
                {url ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- a media-library URL previewed inside the editor; next/image remote patterns are per shop and not worth it here
                    <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
                ) : (
                    <span className="flex flex-col items-center gap-1 p-3 text-center text-body-sm text-muted-foreground">
                        <ImagePlus aria-hidden="true" className="size-6" />
                        {over ? t("imageDrop") : t("imageEmpty")}
                    </span>
                )}
                {busy ? (
                    <span className="absolute inset-0 grid place-items-center bg-surface/70 text-body-sm">
                        <span className="flex items-center gap-2">
                            <Spinner className="size-4" />
                            {t("imageUploading")}
                        </span>
                    </span>
                ) : null}
            </div>
            <div className="flex gap-2">
                <label
                    htmlFor={inputId}
                    className={cn(
                        buttonClasses({ variant: "secondary", size: "sm" }),
                        "cursor-pointer gap-1.5",
                        disabled && "pointer-events-none opacity-50",
                    )}
                >
                    <Upload aria-hidden="true" className="size-4" />
                    {url ? t("imageReplace") : t("imageUpload")}
                </label>
                <input
                    id={inputId}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={disabled || busy}
                    onChange={(event) => {
                        void upload(event.target.files?.[0]);
                        event.target.value = "";
                    }}
                />
                {value ? (
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onChange(null)}
                        className={cn(buttonClasses({ variant: "ghost", size: "sm" }), "gap-1.5")}
                    >
                        <Trash2 aria-hidden="true" className="size-4" />
                        {t("imageRemove")}
                    </button>
                ) : null}
            </div>
        </FieldShell>
    );
}
