import { describe, expect, it } from "vitest";

import { groupReferences, type MediaReference, mediaFormat, referenceHref, suggestedAlt } from "./references";

const ref = (partial: Partial<MediaReference>): MediaReference => ({
    kind: "product",
    role: "gallery",
    id: 1,
    label: "گوشی",
    detail: "DK-1",
    trashed: false,
    ...partial,
});

describe("referenceHref", () => {
    it("opens each record where the admin edits it", () => {
        expect(referenceHref("product", 7)).toBe("/products/7");
        expect(referenceHref("category", 3)).toBe("/products/categories?sheets=taxonomy.detail~category:3");
        expect(referenceHref("brand", 4)).toBe("/products/brands?sheets=taxonomy.detail~brand:4");
        expect(referenceHref("collection", 2)).toBe("/marketing/collections/2");
        expect(referenceHref("page", 9)).toBe("/pages/9");
        expect(referenceHref("order", 12)).toBe("/orders/12");
        expect(referenceHref("banner", 5)).toBe("/design");
        expect(referenceHref("design", null)).toBe("/design");
        expect(referenceHref("branding", null)).toBe("/design");
    });
});

describe("groupReferences", () => {
    it("folds the roles of one record into one row and keeps the order", () => {
        const rows = groupReferences([
            ref({ role: "featured" }),
            ref({ role: "description" }),
            ref({ kind: "banner", role: "design_draft", id: null, label: null, detail: null }),
            ref({ kind: "design", role: "design_draft", id: null, label: null, detail: null }),
            ref({ kind: "design", role: "design_published", id: null, label: null, detail: null }),
        ]);
        expect(rows.map((row) => [row.key, row.roles])).toEqual([
            ["product:1", ["featured", "description"]],
            ["banner:-", ["design_draft"]],
            ["design:-", ["design_draft", "design_published"]],
        ]);
        expect(rows[1]?.href).toBe("/design");
    });

    it("drops a variation's SKU from the record row (the product's own detail stays)", () => {
        const [row] = groupReferences([ref({ role: "variation", detail: "DK-1-RED" })]);
        expect(row?.detail).toBeNull();
    });
});

describe("suggestedAlt", () => {
    it("offers the featuring product's name unless the alt already is it", () => {
        const refs = [ref({ role: "gallery", label: "دیگر", id: 2 }), ref({ role: "featured", label: "گوشی سامسونگ" })];
        expect(suggestedAlt(refs, "")).toBe("گوشی سامسونگ");
        expect(suggestedAlt(refs, " گوشی سامسونگ ")).toBeNull();
        expect(suggestedAlt([ref({ kind: "banner", role: "design_published" })], "")).toBeNull();
        expect(suggestedAlt([ref({ role: "download" })], "")).toBeNull();
    });
});

describe("mediaFormat", () => {
    it("names the stored format and the uploaded extension when it was converted", () => {
        expect(mediaFormat("image/webp", "phone.jpg")).toEqual({ format: "WebP", convertedFrom: "JPG" });
        expect(mediaFormat("image/webp", "phone.webp")).toEqual({ format: "WebP", convertedFrom: null });
        expect(mediaFormat("image/jpeg", "a.JPG")).toEqual({ format: "JPEG", convertedFrom: null });
        expect(mediaFormat("image/svg+xml", "logo.svg")).toEqual({ format: "SVG", convertedFrom: null });
        expect(mediaFormat("application/pdf", "invoice")).toEqual({ format: "PDF", convertedFrom: null });
        expect(mediaFormat(null, "x.png")).toEqual({ format: null, convertedFrom: null });
    });
});
