"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AdminMedia } from "#/lib/types";

import { useUploadMedia } from "./queries";

export interface UploadQueueEntry {
    id: string;
    file: File;
    status: "queued" | "uploading" | "uploaded" | "failed";
    percent: number;
    /**
     * Object URL for image files, used as a client-side thumbnail before the server URL is known.
     * `null` for non-images. Always revoked on entry removal / clear to avoid leaking.
     */
    previewUrl: string | null;
    /** The created row, once uploaded. */
    row: AdminMedia | null;
}

interface UploadQueueOptions {
    /** Uploads run only while the host is open (the dialog, the picker). */
    active: boolean;
    /** Upload into this folder (the folder on screen); unfiled when null. */
    folderId: number | null;
    /** Called once per file the API accepted. */
    onUploaded: (row: AdminMedia) => void;
}

/**
 * The media upload queue shared by the library's upload dialog and the picker: files queue on drop
 * or pick and upload one at a time (the server's per-request accounting stays honest), each with
 * its own XHR progress. The caller owns the presentation.
 */
export function useUploadQueue({ active, folderId, onUploaded }: UploadQueueOptions) {
    const upload = useUploadMedia();
    const [queue, setQueue] = useState<UploadQueueEntry[]>([]);
    const counter = useRef(0);

    const addFiles = useCallback((files: FileList | readonly File[]) => {
        const fresh: UploadQueueEntry[] = [];
        for (const file of Array.from(files)) {
            counter.current += 1;
            const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
            fresh.push({
                id: `${Date.now()}-${counter.current}`,
                file,
                status: "queued",
                percent: 0,
                previewUrl,
                row: null,
            });
        }
        if (fresh.length > 0) setQueue((current) => [...current, ...fresh]);
    }, []);

    const removeEntry = useCallback((id: string) => {
        setQueue((current) => {
            const next: UploadQueueEntry[] = [];
            for (const entry of current) {
                const drop = entry.id === id && entry.status !== "uploading";
                if (drop && entry.previewUrl !== null) URL.revokeObjectURL(entry.previewUrl);
                if (!drop) next.push(entry);
            }
            return next;
        });
    }, []);

    /** Empties the queue (revoking the local previews); an upload in flight still lands. */
    const clear = useCallback(() => {
        setQueue((current) => {
            for (const entry of current) {
                if (entry.previewUrl !== null) URL.revokeObjectURL(entry.previewUrl);
            }
            return [];
        });
    }, []);

    useEffect(() => {
        if (!active) return;
        const nextQueued = queue.find((entry) => entry.status === "queued");
        const hasInFlight = queue.some((entry) => entry.status === "uploading");
        if (nextQueued === undefined || hasInFlight) return;

        setQueue((current) =>
            current.map((entry) => (entry.id === nextQueued.id ? { ...entry, status: "uploading", percent: 0 } : entry)),
        );

        upload.mutate(
            {
                file: nextQueued.file,
                folderId,
                onProgress: (percent) =>
                    setQueue((current) => current.map((entry) => (entry.id === nextQueued.id ? { ...entry, percent } : entry))),
            },
            {
                onSuccess: (row) => {
                    setQueue((current) =>
                        current.map((entry) =>
                            entry.id === nextQueued.id ? { ...entry, status: "uploaded", percent: 100, row } : entry,
                        ),
                    );
                    onUploaded(row);
                },
                onError: () => {
                    setQueue((current) =>
                        current.map((entry) => (entry.id === nextQueued.id ? { ...entry, status: "failed" } : entry)),
                    );
                },
            },
        );
    }, [active, queue, upload, onUploaded, folderId]);

    const total = queue.length;
    const done = queue.filter((entry) => entry.status === "uploaded" || entry.status === "failed").length;
    return { queue, addFiles, removeEntry, clear, total, done };
}
