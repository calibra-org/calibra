"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useUploadMedia } from "#/components/media-library/queries";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import type { AdminMedia } from "#/lib/types";

export interface PendingUpload {
    key: string;
    name: string;
    /** A local `blob:` preview while the file uploads; never saved anywhere. */
    preview: string;
    status: "queued" | "uploading" | "failed";
    percent: number;
    error: string | null;
    file: File;
}

let sequence = 0;

/** Only images belong in a product gallery. */
export function splitImageFiles(files: readonly File[]): { images: File[]; rejected: number } {
    const images = files.filter((file) => file.type.startsWith("image/"));
    return { images, rejected: files.length - images.length };
}

/**
 * The gallery's upload queue. Files go through the media library's own upload (`POST media`:
 * object storage, WebP + variants, listed in the library), one at a time in the order they were
 * added, each with real progress. A finished upload leaves the queue and hands its row (and its
 * local preview, which the caller now owns and must revoke) to `onUploaded` in the same tick, so
 * its tile turns into the image tile in place, with no shift and no blank frame.
 * A failed one stays as a tile with retry / dismiss.
 */
export function useGalleryUploads(onUploaded: (media: AdminMedia, preview: string) => void) {
    const upload = useUploadMedia();
    const [items, setItems] = useState<PendingUpload[]>([]);
    const itemsRef = useRef<PendingUpload[]>([]);
    const running = useRef(false);
    const onUploadedRef = useRef(onUploaded);
    const uploadRef = useRef(upload.mutateAsync);
    useEffect(() => {
        onUploadedRef.current = onUploaded;
        uploadRef.current = upload.mutateAsync;
    });

    const commit = useCallback((update: (current: PendingUpload[]) => PendingUpload[]) => {
        itemsRef.current = update(itemsRef.current);
        setItems(itemsRef.current);
    }, []);
    const patch = useCallback(
        (key: string, next: Partial<PendingUpload>) =>
            commit((current) => current.map((item) => (item.key === key ? { ...item, ...next } : item))),
        [commit],
    );

    const pump = useCallback(async () => {
        if (running.current) return;
        running.current = true;
        try {
            for (;;) {
                const next = itemsRef.current.find((item) => item.status === "queued");
                if (next === undefined) break;
                patch(next.key, { status: "uploading", percent: 0, error: null });
                try {
                    const media = await uploadRef.current({
                        file: next.file,
                        onProgress: (percent) => patch(next.key, { percent }),
                    });
                    commit((current) => current.filter((item) => item.key !== next.key));
                    onUploadedRef.current(media, next.preview);
                } catch (error) {
                    patch(next.key, { status: "failed", error: proxyErrorMessage(error) ?? null });
                }
            }
        } finally {
            running.current = false;
        }
    }, [commit, patch]);

    const add = useCallback(
        (files: readonly File[]) => {
            if (files.length === 0) return;
            const fresh = files.map((file): PendingUpload => {
                sequence += 1;
                return {
                    key: `upload-${Date.now()}-${sequence}`,
                    name: file.name,
                    preview: URL.createObjectURL(file),
                    status: "queued",
                    percent: 0,
                    error: null,
                    file,
                };
            });
            commit((current) => [...current, ...fresh]);
            void pump();
        },
        [commit, pump],
    );

    const retry = useCallback(
        (key: string) => {
            patch(key, { status: "queued", percent: 0, error: null });
            void pump();
        },
        [patch, pump],
    );

    const dismiss = useCallback(
        (key: string) =>
            commit((current) => {
                const gone = current.find((item) => item.key === key && item.status !== "uploading");
                if (gone !== undefined) URL.revokeObjectURL(gone.preview);
                return gone === undefined ? current : current.filter((item) => item.key !== key);
            }),
        [commit],
    );

    useEffect(
        () => () => {
            for (const item of itemsRef.current) URL.revokeObjectURL(item.preview);
        },
        [],
    );

    return { items, add, retry, dismiss, busy: items.some((item) => item.status !== "failed") };
}
