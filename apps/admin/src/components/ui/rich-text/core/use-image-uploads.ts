"use client";

import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef } from "react";

import { useUploadMedia } from "#/components/media-library/queries";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";

import { failUpload, imageFilesOf, insertUploadingImage, resolveUpload } from "./image-node";

let uploadSequence = 0;

/**
 * Uploads image files dropped, pasted or picked into the editor through the media library's own
 * upload (`POST media`: object storage, WebP + variants, listed in the library), with a placeholder
 * in the text while each one runs. Never inlines bytes: the placeholder's local `blob:` preview is
 * refused by the sanitizer, and is swapped for the stored URL when the upload lands. The image's
 * use is then found by the library's «کاربردها» like any description image (it matches `<img src>`).
 *
 * A single file opens the alt-text dialog at once (`onSingle`), over the local preview; several
 * files carry the «متن جایگزین ندارد» chip instead. Previews are released when the editor unmounts,
 * since a dialog may still be showing one after its upload landed.
 */
export function useImageUploads(editor: Editor | null, onSingle?: (fileId: string, preview: string) => void) {
    const t = useTranslations("RichTextEditor");
    const upload = useUploadMedia();
    const previews = useRef(new Set<string>());

    useEffect(() => {
        const urls = previews.current;
        return () => {
            for (const url of urls) URL.revokeObjectURL(url);
            urls.clear();
        };
    }, []);

    const uploadFiles = useCallback(
        (list: FileList | File[] | null | undefined, at?: number): number => {
            if (editor === null || !list) return 0;
            const all = Array.from(list);
            const files = imageFilesOf(all);
            if (files.length < all.length) {
                toast.add({ title: t("imageNotAnImage"), timeout: 4000, data: { tone: "warning" } });
            }
            let position = at;
            for (const file of files) {
                uploadSequence += 1;
                const id = `upload-${Date.now()}-${uploadSequence}`;
                const preview = URL.createObjectURL(file);
                previews.current.add(preview);
                insertUploadingImage(editor, id, preview, position);
                /** The next file goes after this one: inserting moved the selection past it. */
                position = undefined;
                upload
                    .mutateAsync({ file })
                    .then((media) => {
                        if (editor.isDestroyed) return;
                        resolveUpload(
                            editor,
                            id,
                            { url: media.url, width: media.width, height: media.height, id: media.id },
                            media.alt,
                        );
                    })
                    .catch((error: unknown) => {
                        if (!editor.isDestroyed) failUpload(editor, id);
                        toast.add({
                            title: t("imageUploadFailed", { name: file.name }),
                            description: proxyErrorMessage(error) ?? undefined,
                            timeout: 5000,
                            data: { tone: "error" },
                        });
                    });
                /** One file: ask for its alt text now, over the local preview, while it uploads. */
                if (files.length === 1) onSingle?.(id, preview);
            }
            return files.length;
        },
        [editor, upload, t, onSingle],
    );

    return uploadFiles;
}
