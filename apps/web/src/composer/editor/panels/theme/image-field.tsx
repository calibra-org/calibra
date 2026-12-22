"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";

import { useEditor, useEditorStore } from "../../state/context";
import { Button, cn, Spinner } from "../../ui";

import { rememberImage, uploadedImage, uploadImage } from "./media";

/**
 * The logo / favicon control: a drop zone with a preview, "choose image" and "remove". The file goes
 * through the media pipeline first; only its id lands in the draft theme (the API re-checks that the
 * id is this shop's own image on every save).
 */
export function ImageField({
    label,
    help,
    value,
    onChange,
    disabled,
    shape,
    automatic,
    testId,
}: {
    label: string;
    help: string;
    value: { media_id: number } | null;
    onChange: (next: { media_id: number } | null) => void;
    disabled: boolean;
    /** `wide` for a logo, `square` for a favicon. */
    shape: "wide" | "square";
    /** The image the shop shows while none is chosen (its first-letter icon). */
    automatic?: string;
    testId: string;
}) {
    const t = useTranslations("composer.theme.identity");
    const locale = useLocale();
    const store = useEditorStore();
    const refs = useEditor((s) => s.refs);
    const input = useRef<HTMLInputElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [over, setOver] = useState(false);
    const id = useId();

    const url = value ? (uploadedImage(value.media_id) ?? refs.media[String(value.media_id)]?.url ?? null) : null;

    const upload = async (file: File | undefined) => {
        if (!file || disabled) return;
        if (!file.type.startsWith("image/")) {
            setError(t("notImage"));
            return;
        }
        setBusy(true);
        setError(null);
        const result = await uploadImage(file, { tabId: store.api.tabId, locale });
        setBusy(false);
        if (!result.ok) {
            setError(t("uploadFailed"));
            return;
        }
        rememberImage(result.id, result.url);
        onChange({ media_id: result.id });
    };

    return (
        <div className="flex flex-col gap-1.5" data-testid={testId}>
            <span id={`${id}-label`} className="text-body-sm font-medium text-foreground">
                {label}
            </span>
            <div
                onDragOver={(event) => {
                    if (disabled) return;
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    setOver(false);
                    void upload(event.dataTransfer.files[0]);
                }}
                className={cn(
                    "flex items-center gap-3 rounded-tile border border-dashed p-2 transition-colors",
                    over ? "border-accent-ink bg-accent-soft/50" : "border-border-strong bg-muted/40",
                )}
            >
                <span
                    className={cn(
                        "grid shrink-0 place-items-center overflow-hidden rounded-control border border-border bg-surface",
                        shape === "wide" ? "h-12 w-24" : "size-12",
                    )}
                >
                    {busy ? (
                        <Spinner className="size-5" />
                    ) : url ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- a just-uploaded media URL on the shop's bucket; next/image adds nothing in the editor
                        <img src={url} alt="" className="max-h-full max-w-full object-contain" />
                    ) : value ? (
                        <span className="px-1 text-center text-caption text-muted-foreground">
                            {t("unknownImage", { id: value.media_id })}
                        </span>
                    ) : automatic ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- a tiny generated SVG; next/image adds nothing
                        <img src={automatic} alt="" className="size-8" />
                    ) : (
                        <ImageUp aria-hidden="true" className="size-5 text-muted-foreground" />
                    )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap gap-1.5">
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled || busy}
                            aria-describedby={`${id}-help`}
                            onClick={() => input.current?.click()}
                        >
                            {busy ? t("uploading") : value ? t("replace") : t("upload")}
                        </Button>
                        {value ? (
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={disabled || busy}
                                iconStart={<Trash2 className="size-4" />}
                                onClick={() => onChange(null)}
                            >
                                {t("remove")}
                            </Button>
                        ) : null}
                    </div>
                    <span id={`${id}-help`} className="text-caption text-muted-foreground">
                        {help}
                    </span>
                </div>
                <input
                    ref={input}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                    aria-labelledby={`${id}-label`}
                    className="sr-only"
                    tabIndex={-1}
                    onChange={(event) => {
                        void upload(event.target.files?.[0]);
                        event.target.value = "";
                    }}
                />
            </div>
            {error ? (
                <p role="alert" className="text-caption text-danger-ink">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
