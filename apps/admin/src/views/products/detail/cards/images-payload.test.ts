import { describe, expect, it } from "vitest";

import { emptyProductDetailValues, formValuesToPayload } from "../schema";

import { addImages, makeCover, moveImage, removeImages, replaceImage } from "./images-model";

/**
 * The gallery only rewrites `imageMediaIds`; the header Save sends it as `image_media_ids` in
 * display order (index 0 is the cover), exactly as before the gallery overhaul.
 */
describe("gallery edits → save payload", () => {
    const payloadFor = (ids: number[]) => formValuesToPayload({ ...emptyProductDetailValues(), imageMediaIds: ids });

    it("sends the ids in display order under image_media_ids, cover first", () => {
        let ids = [11, 22, 33, 44];
        ids = makeCover(ids, 33);
        ids = moveImage(ids, 3, 1);
        ids = addImages(ids, [55]);
        ids = replaceImage(ids, 22, 66);
        ids = removeImages(ids, new Set([11]));
        const payload = payloadFor(ids);
        expect(payload.image_media_ids).toEqual([33, 44, 66, 55]);
        expect(payload).not.toHaveProperty("images");
        expect(payload).not.toHaveProperty("featured_media_id");
    });

    it("sends an empty list when every image is removed", () => {
        expect(payloadFor(removeImages([1, 2], new Set([1, 2]))).image_media_ids).toEqual([]);
    });

    it("adds no other image key than before", () => {
        const keys = Object.keys(payloadFor([1])).filter((key) => key.includes("image") || key.includes("media"));
        expect(keys).toEqual(["image_media_ids"]);
    });
});
