import { POST_DEFAULTS } from "@raayti/composer/post";
import { ReactNodeViewRenderer } from "@tiptap/react";

import { FigureImage, type ImageAttrs } from "#/components/ui/rich-text/core/image-node";
import { ImageView } from "#/components/ui/rich-text/core/image-view";

/** The post image's attributes: the core image's plus the stored `media_id`. */
export interface PostImageAttrs extends ImageAttrs {
    /** The media-library row; `null` only while the file uploads. */
    media_id: number | null;
}

/**
 * The post's image: the core figure image (same dialog, bubble menu, uploads and node view) that
 * also holds the `media_id` it was picked or uploaded as. Only `media_id`, `alt`, `caption`, `size`
 * and `align` are stored; `src` / `width` / `height` are editor-only (the node view resolves an
 * empty `src` from the media library, see `RichTextUi.imageSrc`), and `stripEditorOnly` drops an
 * image that has no `media_id` yet. A top-level block: never inside a list, callout or table cell.
 */
export const PostImage = FigureImage.extend({
    group: "topBlock",

    addAttributes() {
        const parent = (this.parent?.() ?? {}) as Record<string, object>;
        return {
            ...parent,
            media_id: {
                default: null,
                rendered: false,
                parseHTML: (element: HTMLElement) => {
                    const value = Number(element.getAttribute("data-media-id"));
                    return Number.isSafeInteger(value) && value > 0 ? value : null;
                },
            },
            size: { ...parent.size, default: POST_DEFAULTS.imageSize },
            align: { ...parent.align, default: POST_DEFAULTS.imageAlign },
        };
    },

    /** The figure carries `data-media-id`, so a copy and paste inside the editor keeps the image. */
    renderHTML(props) {
        const out = this.parent!(props) as [string, Record<string, string>, ...unknown[]];
        const id = props.node.attrs.media_id as number | null;
        return id === null ? out : [out[0], { ...out[1], "data-media-id": String(id) }, ...out.slice(2)];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ImageView);
    },
});
