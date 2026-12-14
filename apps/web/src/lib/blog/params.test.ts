import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { archiveIdParam, blogPageParam, postIdParam } from "./params";

describe("blog route params", () => {
    it("reads a post id and refuses anything else", () => {
        assert.equal(postIdParam("12"), 12);
        for (const raw of ["__shell__", "012", "0", "-1", "۱۲", "1.5", ""]) assert.equal(postIdParam(raw), null, raw);
    });

    it("reads a category or tag id the same way", () => {
        assert.equal(archiveIdParam("3"), 3);
        for (const raw of ["__shell__", "03", "۳", ""]) assert.equal(archiveIdParam(raw), null, raw);
    });

    it("reads list pages from 2 in canonical digits", () => {
        assert.equal(blogPageParam("2"), 2);
        assert.equal(blogPageParam("40"), 40);
        for (const raw of ["1", "__shell__", "02", "۲", "", "1234567"]) assert.equal(blogPageParam(raw), null, raw);
    });
});
