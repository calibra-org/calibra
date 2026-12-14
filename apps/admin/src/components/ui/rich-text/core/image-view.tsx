"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useTranslations } from "next-intl";

import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle } from "#/icons";
import { cn } from "#/lib/utils";

import { useRichTextUi } from "./context";
import type { ImageAttrs } from "./image-node";
import type { ImageAlign, ImageSize } from "./model";

/** Width per size preset; the storefront uses the same thirds (`apps/web` rich-text CSS). */
export const IMAGE_SIZE_CLASS: Record<ImageSize, string> = {
    small: "w-1/3 min-w-32",
    medium: "w-2/3 min-w-48",
    full: "w-full",
};

/** Logical placement, so `start` sits on the right of a Persian description and the left of an English one. */
export const IMAGE_ALIGN_CLASS: Record<ImageAlign, string> = {
    start: "me-auto",
    center: "mx-auto",
    end: "ms-auto",
};

/**
 * The image node in the editor: the picture at its chosen size and place, its caption, a dimmed
 * preview with a spinner while the file uploads, and a warning chip when it has no alt text (which
 * opens the alt dialog while the text is editable). Selecting it shows the image bubble menu (size, place, replace, remove).
 */
export function ImageView({ node, selected, getPos, editor }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor");
    const ui = useRichTextUi();
    const attrs = node.attrs as ImageAttrs;
    const src = attrs.src ?? ui?.imageSrc?.(node.attrs) ?? null;
    const uploading = attrs.uploadId !== null;
    const missingAlt = !uploading && (attrs.alt ?? "").trim() === "";
    /** A read-only text (a trashed post) still shows the warning, but nothing opens from it. */
    const editable = editor.isEditable;

    const editDetails = () => {
        const pos = getPos();
        if (typeof pos === "number") ui?.editImage(pos);
    };

    return (
        <NodeViewWrapper
            as="figure"
            data-size={attrs.size}
            data-align={attrs.align}
            className={cn("my-3 block max-w-full", IMAGE_SIZE_CLASS[attrs.size], IMAGE_ALIGN_CLASS[attrs.align])}
        >
            <div
                data-drag-handle=""
                className={cn(
                    "relative overflow-hidden rounded-md bg-inset",
                    selected && "outline-2 outline-selected-edge outline-offset-2",
                )}
            >
                {src === null && !uploading && <div className="aspect-video w-full" aria-hidden="true" />}
                {src !== null && (
                    // oxlint-disable-next-line nextjs/no-img-element -- media-bucket or local blob: preview inside a contenteditable; next/image cannot render in a ProseMirror node view
                    <img
                        src={src}
                        alt={attrs.alt ?? ""}
                        width={attrs.width ?? undefined}
                        height={attrs.height ?? undefined}
                        draggable={false}
                        className={cn("block h-auto w-full", uploading && "opacity-50")}
                    />
                )}
                {uploading && (
                    <output className="absolute inset-0 flex items-center justify-center gap-2 text-foreground text-meta">
                        <span className="flex items-center gap-2 rounded-md bg-card px-2.5 py-1.5 shadow-popover">
                            <Spinner size="sm" />
                            {t("imageUploading")}
                        </span>
                    </output>
                )}
                {missingAlt && !editable && (
                    <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-md bg-warning-subtle px-2 py-1 font-medium text-meta text-warning">
                        <AlertTriangle className="size-3.5" aria-hidden="true" />
                        {t("imageMissingAlt")}
                    </span>
                )}
                {missingAlt && editable && (
                    <button
                        type="button"
                        contentEditable={false}
                        onClick={editDetails}
                        className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-md bg-warning-subtle px-2 py-1 font-medium text-meta text-warning outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <AlertTriangle className="size-3.5" aria-hidden="true" />
                        {t("imageMissingAlt")}
                    </button>
                )}
            </div>
            {attrs.caption.trim() !== "" && (
                <figcaption className="mt-1.5 text-center text-meta text-muted-foreground">{attrs.caption}</figcaption>
            )}
        </NodeViewWrapper>
    );
}
