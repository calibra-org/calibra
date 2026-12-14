import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { postSchema } from "./schema";

/**
 * The committed `post-schema.fixture.json` is what the admin mirrors (it does not depend on this
 * package). This test fails when the schema changes without the fixture; regenerate with
 * `UPDATE_POST_SCHEMA=1 pnpm --filter @raayti/composer test` (then `pnpm format:fix`), then update the admin mirror until
 * its parity test passes.
 */
const FIXTURE = fileURLToPath(new URL("./post-schema.fixture.json", import.meta.url));

describe("post-schema.fixture.json", () => {
    it("matches the schema", () => {
        const expected = JSON.stringify(postSchema(), null, 4);
        if (process.env.UPDATE_POST_SCHEMA === "1") writeFileSync(FIXTURE, `${expected}\n`);
        expect(JSON.parse(readFileSync(FIXTURE, "utf8"))).toEqual(JSON.parse(expected));
    });
});
