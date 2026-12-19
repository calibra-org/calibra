import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { meaningfulUpdate } from "./updated";

describe("meaningfulUpdate", () => {
    const published = "2026-12-01T10:00:00Z";

    test("an edit more than a day later is shown", () => {
        assert.equal(meaningfulUpdate(published, "2026-12-02T10:00:01Z"), "2026-12-02T10:00:01Z");
        assert.equal(meaningfulUpdate(published, "2026-12-15T08:00:00Z"), "2026-12-15T08:00:00Z");
    });

    test("an edit within a day, none, or a bad date is not", () => {
        assert.equal(meaningfulUpdate(published, "2026-12-02T10:00:00Z"), null);
        assert.equal(meaningfulUpdate(published, "2026-12-01T18:00:00Z"), null);
        assert.equal(meaningfulUpdate(published, null), null);
        assert.equal(meaningfulUpdate(published, "nope"), null);
        assert.equal(meaningfulUpdate("2026-12-05T00:00:00Z", "2026-12-01T00:00:00Z"), null);
    });
});
