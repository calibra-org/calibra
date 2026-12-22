import assert from "node:assert/strict";
import { test } from "node:test";

import { loginLayout } from "./login-design";

const design = (settings?: Record<string, unknown>) => ({ document: { pages: settings ? { login: { settings } } : {} } });

test("the sign-in page follows its own page setting, two columns by default", () => {
    assert.equal(loginLayout(design({ layout: "centered" })), "centered");
    assert.equal(loginLayout(design({ layout: "split" })), "split");
    assert.equal(loginLayout(design({ layout: "popup" })), "split");
    assert.equal(loginLayout(design()), "split");
});
