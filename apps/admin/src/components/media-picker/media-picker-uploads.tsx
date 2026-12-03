"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import type { UploadQueueEntry } from "#/components/media-library/use-upload-queue";
import { Progress } from "#/components/ui/progress";
import { FileIcon, TriangleAlert, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

interface MediaPickerUploadsProps {
    queue: readonly UploadQueueEntry[];
    columnsClassName: string;
    onDismiss: (id: string) => void;
}

/**
 * Files uploading inside the picker, as tiles at the head of the grid (same size and columns as the
 * library's tiles, so the grid never jumps): the local preview under a progress bar, or the failure
 * with a dismiss. A finished file leaves this row and shows up as a real, selected tile in the grid.
 */
export function MediaPickerUploads({ queue, columnsClassName, onDismiss }: MediaPickerUploadsProps) {
    const t = useTranslations("MediaPicker");
    const locale = useLocale() as Locale;
    const pending = queue.filter((entry) => entry.status !== "uploaded");
    if (pending.length === 0) return null;
    const done = queue.filter((entry) => entry.status !== "queued" && entry.status !== "uploading").length;
    return (
        <section aria-label={t("uploading", { done: formatNumber(done, locale), total: formatNumber(queue.length, locale) })}>
            <p className="mb-2 text-meta text-muted-foreground" aria-live="polite">
                {t("uploading", { done: formatNumber(done, locale), total: formatNumber(queue.length, locale) })}
            </p>
            <ul className={cn("grid gap-3", columnsClassName)}>
                {pending.map((entry) => (
                    <li
                        key={entry.id}
                        data-upload-status={entry.status}
                        className={cn(
                            "relative flex aspect-square flex-col overflow-hidden rounded-lg border bg-inset",
                            entry.status === "failed" ? "border-danger" : "border-border",
                        )}
                    >
                        {entry.previewUrl === null ? (
                            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-2 text-center">
                                <FileIcon className="size-8 text-faint" aria-hidden="true" />
                                <bdi className="line-clamp-2 break-all text-meta text-muted-foreground">{entry.file.name}</bdi>
                            </div>
                        ) : (
                            // oxlint-disable-next-line nextjs/no-img-element -- local blob preview, no Next/Image loader configured
                            <img
                                src={entry.previewUrl}
                                alt=""
                                className={cn("size-full object-cover", entry.status !== "failed" && "opacity-60")}
                            />
                        )}
                        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 bg-card px-2 py-2">
                            {entry.status === "failed" ? (
                                <p className="flex items-center gap-1.5 text-danger text-meta">
                                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                                    <span className="min-w-0 flex-1 truncate">{t("uploadFailed")}</span>
                                </p>
                            ) : (
                                <>
                                    <bdi className="truncate text-meta text-muted-foreground" dir="ltr">
                                        {entry.file.name}
                                    </bdi>
                                    <Progress value={entry.percent} aria-label={t("uploadProgress", { name: entry.file.name })} />
                                </>
                            )}
                        </div>
                        {entry.status === "failed" || entry.status === "queued" ? (
                            <button
                                type="button"
                                onClick={() => onDismiss(entry.id)}
                                aria-label={t("dismissUpload", { name: entry.file.name })}
                                className="absolute end-2 top-2 inline-flex size-7 items-center justify-center rounded-md bg-background/85 text-foreground shadow-xs outline-none hover:bg-background focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                            >
                                <X className="size-4" aria-hidden="true" />
                            </button>
                        ) : null}
                    </li>
                ))}
            </ul>
        </section>
    );
}
