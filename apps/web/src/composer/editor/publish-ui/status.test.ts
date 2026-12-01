import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { saveStatus } from "./status";

describe("save status pill", () => {
    test("a fixed page: saved and published, or not", () => {
        assert.equal(saveStatus("saved", false, true), "published");
        assert.equal(saveStatus("saved", true, true), "unpublished");
        assert.equal(saveStatus("dirty", false, true), "saving");
        assert.equal(saveStatus("error", false, true), "error");
        assert.equal(saveStatus("saved", false, false), "readOnly");
    });

    test("a content page is 'everything published' only when the site-wide part is too, and says when it is hidden", () => {
        assert.equal(saveStatus("saved", false, true, { designHasUnpublished: true, hidden: false }), "siteUnpublished");
        assert.equal(saveStatus("saved", false, true, { designHasUnpublished: false, hidden: true }), "hidden");
        assert.equal(saveStatus("saved", true, true, { designHasUnpublished: true, hidden: true }), "unpublished");
        assert.equal(saveStatus("saved", false, true, { designHasUnpublished: false, hidden: false }), "published");
    });
});
