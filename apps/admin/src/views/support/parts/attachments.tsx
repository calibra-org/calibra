"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ClipboardEvent, type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { formatFileSize } from "#/components/media-library/types";
import { IconButton } from "#/components/ui/button";
import { Progress } from "#/components/ui/progress";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, FileText, ShieldAlert, X } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type SupportAttachment, useUploadSupportAttachment } from "#/lib/queries/support";
import {
    type AttachmentLimits,
    attachmentProblem,
    DEFAULT_ATTACHMENT_LIMITS,
    effectiveType,
    isImageType,
    needsPrivacyNote,
} from "#/lib/support/attachments";
import { cn } from "#/lib/utils";

/**
 * Attachments for a new ticket or a reply (`docs/support.md` §2 step 7): drag and drop, paste a
 * screenshot, the file chooser or (on a phone) the camera. Each file uploads at once as a pending
 * attachment with its own progress; the ticket or reply claims the finished ids. A failed upload
 * stays in the tray with the reason so the member can remove it.
 */

export interface QueuedAttachment {
    key: string;
    name: string;
    size: number;
    type: string;
    /** An object URL for an image thumbnail while it uploads. */
    preview: string | null;
    progress: number;
    status: "uploading" | "done" | "error";
    attachment: SupportAttachment | null;
    error: string | null;
    privacy: boolean;
}

export interface AttachmentQueue {
    items: QueuedAttachment[];
    add: (files: Iterable<File>) => void;
    remove: (key: string) => void;
    clear: () => void;
    /** Ids of finished uploads, in the order they were added. */
    ids: number[];
    uploading: boolean;
    /** Paste handler for a text field: a pasted screenshot becomes an attachment. */
    onPaste: (event: ClipboardEvent) => void;
}

let sequence = 0;

export function useAttachmentQueue(limits: AttachmentLimits = DEFAULT_ATTACHMENT_LIMITS): AttachmentQueue {
    const t = useTranslations("Support.common.attachments");
    const locale = useLocale() as Locale;
    const upload = useUploadSupportAttachment();
    const [items, setItems] = useState<QueuedAttachment[]>([]);
    const itemsRef = useRef(items);
    useEffect(() => {
        itemsRef.current = items;
    }, [items]);

    const patch = useCallback((key: string, next: Partial<QueuedAttachment>) => {
        setItems((current) => current.map((item) => (item.key === key ? { ...item, ...next } : item)));
    }, []);

    const add = useCallback(
        (files: Iterable<File>) => {
            let count = itemsRef.current.length;
            const accepted: Array<{ file: File; item: QueuedAttachment }> = [];
            for (const file of files) {
                const problem = attachmentProblem(file, count, limits);
                if (problem !== null) {
                    toast.add({
                        title: t(`problem.${problem}`, {
                            name: file.name,
                            max: formatFileSize(limits.maxBytes, locale),
                            count: limits.maxFiles,
                        }),
                        timeout: 4000,
                        data: { tone: "error" },
                    });
                    if (problem === "count") break;
                    continue;
                }
                count += 1;
                sequence += 1;
                const type = effectiveType(file);
                accepted.push({
                    file,
                    item: {
                        key: `att-${sequence}`,
                        name: file.name || t("pastedName"),
                        size: file.size,
                        type,
                        preview: isImageType(type) ? URL.createObjectURL(file) : null,
                        progress: 0,
                        status: "uploading",
                        attachment: null,
                        error: null,
                        privacy: needsPrivacyNote(file),
                    },
                });
            }
            if (accepted.length === 0) return;
            setItems((current) => [...current, ...accepted.map(({ item }) => item)]);
            for (const { file, item } of accepted) {
                upload(file, (progress) => patch(item.key, { progress }))
                    .then((payload) => patch(item.key, { status: "done", progress: 100, attachment: payload.data }))
                    .catch((error: unknown) =>
                        patch(item.key, { status: "error", error: proxyErrorMessage(error) ?? t("uploadFailed") }),
                    );
            }
        },
        [limits, locale, patch, t, upload],
    );

    const remove = useCallback((key: string) => {
        setItems((current) => {
            const gone = current.find((item) => item.key === key);
            if (gone?.preview) URL.revokeObjectURL(gone.preview);
            return current.filter((item) => item.key !== key);
        });
    }, []);

    const clear = useCallback(() => {
        setItems((current) => {
            for (const item of current) if (item.preview) URL.revokeObjectURL(item.preview);
            return [];
        });
    }, []);

    useEffect(
        () => () => {
            for (const item of itemsRef.current) if (item.preview) URL.revokeObjectURL(item.preview);
        },
        [],
    );

    const onPaste = useCallback(
        (event: ClipboardEvent) => {
            const files = Array.from(event.clipboardData?.files ?? []);
            if (files.length === 0) return;
            event.preventDefault();
            add(files);
        },
        [add],
    );

    return {
        items,
        add,
        remove,
        clear,
        ids: items.flatMap((item) => (item.attachment === null ? [] : [item.attachment.id])),
        uploading: items.some((item) => item.status === "uploading"),
        onPaste,
    };
}

/**
 * Drag-and-drop over any area (the description box, the reply composer): files dropped anywhere on
 * it join the queue. While a file is dragged over it the area shows the drop ring.
 */
export function AttachmentDropArea({
    queue,
    className,
    children,
}: {
    queue: AttachmentQueue;
    className?: string;
    children: ReactNode;
}) {
    const t = useTranslations("Support.common.attachments");
    const [over, setOver] = useState(false);
    const depth = useRef(0);
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
    return (
        <div
            className={cn("relative", className)}
            onDragEnter={(event) => {
                if (!hasFiles(event)) return;
                event.preventDefault();
                depth.current += 1;
                setOver(true);
            }}
            onDragOver={(event) => {
                if (hasFiles(event)) event.preventDefault();
            }}
            onDragLeave={() => {
                depth.current = Math.max(0, depth.current - 1);
                if (depth.current === 0) setOver(false);
            }}
            onDrop={(event) => {
                if (!hasFiles(event)) return;
                event.preventDefault();
                depth.current = 0;
                setOver(false);
                queue.add(Array.from(event.dataTransfer.files));
            }}
        >
            {children}
            {over && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-lg border-2 border-drag-indicator border-dashed bg-drop-target font-medium text-foreground text-ui"
                >
                    {t("dropHere")}
                </div>
            )}
        </div>
    );
}

/** The queued files as thumbnails (images) or file rows, each with its progress and a remove ×. */
export function AttachmentTray({ queue }: { queue: AttachmentQueue }) {
    const t = useTranslations("Support.common.attachments");
    const locale = useLocale() as Locale;
    if (queue.items.length === 0) return null;
    const privacy = queue.items.some((item) => item.privacy);
    return (
        <div className="flex flex-col gap-2">
            <ul className="flex flex-wrap gap-2" aria-label={t("trayLabel")}>
                {queue.items.map((item) => (
                    <li
                        key={item.key}
                        className={cn(
                            "relative flex w-44 items-center gap-2 rounded-md border border-border bg-card p-1.5 pe-7",
                            item.status === "error" && "border-danger-border bg-danger-subtle",
                        )}
                    >
                        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-sm bg-inset">
                            {item.preview ? (
                                // oxlint-disable-next-line nextjs/no-img-element -- a local object URL of the file being uploaded; next/image cannot load blob: URLs
                                <img src={item.preview} alt="" className="size-full object-cover" />
                            ) : item.status === "error" ? (
                                <AlertTriangle className="size-4 text-danger" aria-hidden="true" />
                            ) : (
                                <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                            )}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <bdi className="truncate text-meta" title={item.name}>
                                {item.name}
                            </bdi>
                            {item.status === "uploading" ? (
                                <Progress
                                    value={item.progress}
                                    className="h-1"
                                    aria-label={t("uploading", { name: item.name })}
                                />
                            ) : (
                                <span
                                    className={cn(
                                        "truncate text-micro",
                                        item.status === "error" ? "text-danger" : "text-muted-foreground",
                                    )}
                                    title={item.error ?? undefined}
                                >
                                    {item.status === "error" ? item.error : formatFileSize(item.size, locale)}
                                </span>
                            )}
                        </span>
                        <IconButton
                            variant="ghost"
                            size="xs"
                            className="absolute end-1 top-1"
                            aria-label={t("remove", { name: item.name })}
                            onClick={() => queue.remove(item.key)}
                        >
                            <X className="size-3.5" aria-hidden="true" />
                        </IconButton>
                    </li>
                ))}
            </ul>
            {privacy && (
                <p className="flex items-start gap-1.5 text-meta text-muted-foreground">
                    <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                    {t("privacyNote")}
                </p>
            )}
        </div>
    );
}

/** Hidden file inputs behind «افزودن فایل» and (phones) «عکس با دوربین». */
export function useAttachmentPickers(queue: AttachmentQueue, accept: readonly string[]) {
    const fileInput = useRef<HTMLInputElement>(null);
    const cameraInput = useRef<HTMLInputElement>(null);
    const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (files.length > 0) queue.add(files);
    };
    const inputs = (
        <>
            <input
                ref={fileInput}
                type="file"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                accept={[...accept, ".har", ".log", ".txt", ".csv", ".json"].join(",")}
                onChange={onChange}
            />
            <input
                ref={cameraInput}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={onChange}
            />
        </>
    );
    return {
        inputs,
        chooseFile: () => fileInput.current?.click(),
        takePhoto: () => cameraInput.current?.click(),
    };
}
