import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { slideLabels } from "./carousel-labels";

describe("carousel slide labels", () => {
    const name = (index: string, count: string) => `${index}/${count}`;

    it("names every slide with Persian digits on a Persian page", () => {
        assert.deepEqual(slideLabels(3, name, "fa"), ["۱/۳", "۲/۳", "۳/۳"]);
    });

    it("keeps Latin digits in English", () => {
        assert.deepEqual(slideLabels(2, name, "en"), ["1/2", "2/2"]);
    });

    it("is plain data a server component can hand to the client carousel", () => {
        const labels = slideLabels(12, name, "fa");
        assert.equal(labels.length, 12);
        assert.ok(labels.every((label) => typeof label === "string"));
        assert.deepEqual(structuredClone(labels), labels);
        assert.deepEqual(slideLabels(0, name, "fa"), []);
    });
});
