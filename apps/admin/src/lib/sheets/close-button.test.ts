import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

/**
 * Sheets that turn the built-in × off because their own header has one. On a phone a sheet covers the
 * whole screen, so one without a × cannot be closed. Before adding a file here, open its sheet at phone
 * width and check the × is there while it loads, when it fails and once it is loaded
 * (`SheetCloseFallback` covers the states before the header).
 */
const OWN_CLOSE_BUTTON = [
    "views/marketing/deals/deal-sheet-definition.tsx",
    "views/media/media-sheet-definition.tsx",
    "views/orders/list/order-preview-sheet-definition.tsx",
    "views/products/_taxonomy-shared/taxonomy-detail-sheet-definition.tsx",
    "views/products/list/quick-edit/quick-edit-sheet-definition.tsx",
    "views/products/reviews/review-detail-sheet-definition.tsx",
];

describe("sheet close buttons", () => {
    it("only the reviewed sheets hide the built-in one", () => {
        const hiding = readdirSync(SRC, { recursive: true, encoding: "utf8" })
            .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
            .map((file) => join(SRC, file))
            .filter((file) => /withCloseButton(: |=\{)false/.test(readFileSync(file, "utf8")))
            .map((file) => relative(SRC, file).replaceAll("\\", "/"));
        expect(hiding.sort()).toEqual(OWN_CLOSE_BUTTON);
    });
});
