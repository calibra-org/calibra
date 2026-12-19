import { type LinkValue, linkKey } from "@raayti/links";

import type { PostDocument } from "./model";
import { walkPost } from "./walk";

/**
 * The tenant rows a document points at, each list distinct and in document order: what the API
 * checks on a write, the storefront resolves for a render, and media usage lists.
 */

function distinct(ids: number[]): number[] {
    return [...new Set(ids)];
}

/** Every media id: images and gallery items. */
export function postMediaIds(doc: PostDocument | null | undefined): number[] {
    const ids: number[] = [];
    walkPost(doc, (node) => {
        if (node.type === "image") ids.push(node.attrs.media_id);
        else if (node.type === "gallery") for (const item of node.attrs.items ?? []) ids.push(item.media_id);
    });
    return distinct(ids.filter((id) => typeof id === "number"));
}

/** Every product id: product cards and hand-picked product grids. */
export function postProductIds(doc: PostDocument | null | undefined): number[] {
    const ids: number[] = [];
    walkPost(doc, (node) => {
        if (node.type === "productCard") ids.push(node.attrs.product_id);
        else if (node.type === "productGrid" && node.attrs.source === "manual") ids.push(...(node.attrs.product_ids ?? []));
    });
    return distinct(ids.filter((id) => typeof id === "number"));
}

/**
 * Every product the reader meets in the body, in document order and each once: product cards,
 * hand-picked grids and text links to a product. What the storefront loads for the post's product
 * blocks and lists as «محصولات این نوشته». Collection grids are not here (their products come from
 * the collection, see {@link postCollectionIds}).
 */
export function postProductMentions(doc: PostDocument | null | undefined): number[] {
    const ids: number[] = [];
    walkPost(doc, (node) => {
        if (node.type === "productCard") ids.push(node.attrs.product_id);
        else if (node.type === "productGrid" && node.attrs.source === "manual") ids.push(...(node.attrs.product_ids ?? []));
        else if (node.type === "text") {
            for (const mark of node.marks ?? []) {
                if (mark.type === "link" && mark.attrs.link.kind === "product") ids.push(mark.attrs.link.id);
            }
        }
    });
    return distinct(ids.filter((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0));
}

/** Every collection id: product grids that list a collection. */
export function postCollectionIds(doc: PostDocument | null | undefined): number[] {
    const ids: number[] = [];
    walkPost(doc, (node) => {
        if (node.type === "productGrid" && node.attrs.source === "collection" && node.attrs.collection_id) {
            ids.push(node.attrs.collection_id);
        }
    });
    return distinct(ids);
}

/** Every link (text links and buttons), one per target (`linkKey`), in document order. */
export function postLinks(doc: PostDocument | null | undefined): LinkValue[] {
    const seen = new Map<string, LinkValue>();
    const add = (link: LinkValue | undefined) => {
        if (!link) return;
        const key = linkKey(link);
        if (!seen.has(key)) seen.set(key, link);
    };
    walkPost(doc, (node) => {
        if (node.type === "text") for (const mark of node.marks ?? []) if (mark.type === "link") add(mark.attrs.link);
        if (node.type === "button") add(node.attrs.link);
    });
    return [...seen.values()];
}
