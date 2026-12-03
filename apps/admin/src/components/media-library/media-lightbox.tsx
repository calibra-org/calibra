"use client";

import type { ReactNode } from "react";

import { DialogContent, DialogRoot, DialogTitle } from "#/components/ui/dialog";
import { FileText } from "#/icons";
import type { AdminMedia } from "#/lib/types";

import { classifyMediaType } from "./types";

interface MediaLightboxProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    row: AdminMedia;
    closeLabel: string;
    /** Under the stage: the picker's facts and its select / pick actions. */
    children?: ReactNode;
}

/**
 * The original file, large, over everything: the media sheet's zoom and the picker's preview. An
 * image shows whole at its own aspect ratio (never cropped); the picker also previews video, audio
 * and documents, which play or show their name in the same box.
 */
export function MediaLightbox({ open, onOpenChange, row, closeLabel, children }: MediaLightboxProps) {
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="xl" className="max-w-[min(90vw,80rem)] p-2" closeLabel={closeLabel}>
                <DialogTitle className="sr-only">{row.title || row.filename}</DialogTitle>
                <LightboxStage row={row} />
                {children}
            </DialogContent>
        </DialogRoot>
    );
}

function LightboxStage({ row }: { row: AdminMedia }) {
    const category = classifyMediaType(row.mime);
    if (category === "image") {
        return (
            <div className="flex max-h-[85vh] items-center justify-center overflow-auto rounded-md bg-inset">
                {/* oxlint-disable-next-line nextjs/no-img-element -- the original object-storage file; next/image has no loader for the media bucket */}
                <img
                    src={row.url}
                    alt={row.alt ?? ""}
                    width={row.width ?? undefined}
                    height={row.height ?? undefined}
                    className="h-auto max-h-[83vh] w-auto max-w-full object-contain"
                />
            </div>
        );
    }
    if (category === "video") {
        return (
            <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-md bg-black">
                <video src={row.url} controls className="max-h-[75vh] max-w-full">
                    <track kind="captions" />
                </video>
            </div>
        );
    }
    if (category === "audio") {
        return (
            <div className="flex items-center justify-center rounded-md bg-inset p-8">
                <audio src={row.url} controls className="w-full">
                    <track kind="captions" />
                </audio>
            </div>
        );
    }
    return (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-md bg-inset text-muted-foreground">
            <FileText className="size-8" aria-hidden="true" />
            <bdi className="text-ui">{row.filename}</bdi>
        </div>
    );
}
