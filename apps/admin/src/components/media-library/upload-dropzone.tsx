"use client";

import { useTranslations } from "next-intl";
import { type DragEvent, useCallback, useRef, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "#/components/ui/dialog";
import { Progress } from "#/components/ui/progress";
import { Check, FileIcon, Upload, X } from "#/icons";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { type UploadQueueEntry, useUploadQueue } from "./use-upload-queue";

interface UploadDropzoneProps {
    open: boolean;
    onClose: () => void;
    onUploaded: (row: AdminMedia) => void;
    /** Upload into this folder (the folder the library shows); unfiled when null. */
    folderId?: number | null;
}

/**
 * Dialog-housed dropzone that accepts drag-and-drop OR click-to-pick. Each file gets its own
 * row with a progress bar; queued files start uploading immediately (one at a time, through the
 * shared {@link useUploadQueue}). When all uploads finish, the operator can close the dialog with
 * the "Done" button — the parent receives an {@link AdminMedia} callback for each successful
 * upload so the grid stays in sync.
 */
export function UploadDropzone({ open, onClose, onUploaded, folderId = null }: UploadDropzoneProps) {
    const t = useTranslations("Media.upload");
    const { queue, addFiles, removeEntry, clear, total, done } = useUploadQueue({ active: open, folderId, onUploaded });
    const [dragOver, setDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setDragOver(true);
    }, []);

    const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setDragOver(false);
    }, []);

    const handleDrop = useCallback(
        (event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            setDragOver(false);
            if (event.dataTransfer.files.length > 0) addFiles(event.dataTransfer.files);
        },
        [addFiles],
    );

    const handleClose = useCallback(() => {
        clear();
        onClose();
    }, [clear, onClose]);

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? undefined : handleClose())}>
            <DialogContent className="max-w-xl">
                <DialogTitle className="text-body">{t("title")}</DialogTitle>
                <p className="text-muted-foreground text-ui">{t("subtitle")}</p>

                <section
                    aria-label={t("dropHint")}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={cn(
                        "flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed bg-inset px-4 py-8 text-center transition-colors",
                        dragOver ? "border-drag-indicator bg-drop-target" : "border-border-subtle",
                    )}
                >
                    <Upload className="size-7 text-muted-foreground" aria-hidden="true" />
                    <p className="text-muted-foreground text-ui">{t("dropHint")}</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                        {t("browse")}
                    </Button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(event) => {
                            if (event.target.files) addFiles(event.target.files);
                            event.target.value = "";
                        }}
                    />
                </section>

                {queue.length > 0 && (
                    <ul className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto">
                        {queue.map((entry) => (
                            <li
                                key={entry.id}
                                className="flex items-center gap-2 rounded-md border border-border-subtle px-2 py-1.5 text-ui"
                            >
                                <QueueThumbnail entry={entry} />
                                <span className="min-w-0 flex-1 truncate" dir="ltr">
                                    {entry.file.name}
                                </span>
                                <div className="w-24">
                                    <Progress value={entry.percent} />
                                </div>
                                {entry.status === "queued" && (
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        onClick={() => removeEntry(entry.id)}
                                        aria-label={t("remove")}
                                    >
                                        <X className="size-3.5" aria-hidden="true" />
                                    </IconButton>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                <div className="flex items-center justify-between text-meta">
                    <span className="text-muted-foreground">{t("filesCounter", { done, total })}</span>
                    <Button type="button" variant="outline" size="sm" onClick={handleClose}>
                        {t("doneClose")}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

interface QueueThumbnailProps {
    entry: UploadQueueEntry;
}

/**
 * Leading cell of each queue row. Renders a tiny preview of the file the operator just dropped:
 *
 *   - Images get a thumbnail painted from the local blob URL — instant feedback, no waiting on
 *     the server to round-trip the upload.
 *   - Non-images fall back to a generic file icon on a muted square.
 *
 * Status (uploaded ✓ / failed ✕) shows as a corner badge so the row still communicates state at
 * a glance without the thumbnail itself changing. While uploading/queued, the thumbnail stays
 * clean — the progress bar to the right carries the activity signal.
 */
export function QueueThumbnail({ entry }: QueueThumbnailProps) {
    const hasPreview = entry.previewUrl !== null;
    return (
        <div className="relative size-9 shrink-0 overflow-hidden rounded-md border border-border-subtle bg-inset">
            {hasPreview ? (
                /* oxlint-disable-next-line nextjs/no-img-element -- local blob preview, no Next/Image loader configured */
                <img src={entry.previewUrl ?? ""} alt="" className="size-full object-cover" />
            ) : (
                <div className="flex size-full items-center justify-center">
                    <FileIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                </div>
            )}
            {entry.status === "uploaded" && (
                <span
                    aria-hidden="true"
                    className="absolute end-[-3px] top-[-3px] inline-flex size-4 items-center justify-center rounded-full border-2 border-card bg-success-solid text-success-foreground"
                >
                    <Check className="size-2.5" />
                </span>
            )}
            {entry.status === "failed" && (
                <span
                    aria-hidden="true"
                    className="absolute end-[-3px] top-[-3px] inline-flex size-4 items-center justify-center rounded-full border-2 border-card bg-danger-solid text-danger-foreground"
                >
                    <X className="size-2.5" />
                </span>
            )}
        </div>
    );
}
