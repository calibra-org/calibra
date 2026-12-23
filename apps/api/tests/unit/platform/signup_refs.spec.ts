import { test } from "@japa/runner";
import { createHmac } from "node:crypto";

import { clientHash, FORM_MIN_FILL_MS, formDropReason } from "#services/platform/public_form";
import { SIGNUP_REFS, signupRef } from "#services/platform/signup_config";
import env from "#start/env";

test.group("Signup / where a visitor started", () => {
    test("every place the site sends is kept as it is spelled, whatever the case", ({ assert }) => {
        for (const ref of SIGNUP_REFS) {
            assert.equal(signupRef(ref), ref);
            assert.equal(signupRef(` ${ref.toUpperCase()} `), ref);
        }
    });

    test("anything else is null", ({ assert }) => {
        for (const ref of ["start", "<script>", "", null, undefined]) assert.isNull(signupRef(ref));
    });
});

test.group("Public forms / bots and client hashes", () => {
    test("a filled hidden field or an instant submit is a bot", ({ assert }) => {
        const now = 1_800_000_000_000;
        assert.equal(formDropReason({ website: "x" }, now), "honeypot");
        assert.equal(formDropReason({ formStartedAt: now - FORM_MIN_FILL_MS + 1 }, now), "too_fast");
        assert.equal(formDropReason({ formStartedAt: now / 1000 }, now), "too_fast", "Unix seconds work too");
        assert.isNull(formDropReason({ website: " ", formStartedAt: now - FORM_MIN_FILL_MS }, now));
        assert.isNull(formDropReason({ formStartedAt: now + 60_000 }, now), "a clock that runs ahead is no bot");
        assert.isNull(formDropReason({}, now));
    });

    test("the hash keeps its original input, so it still matches the stored ones", ({ assert }) => {
        const expected = createHmac("sha256", env.get("APP_KEY")).update("lead:ip:203.0.113.7").digest("hex");
        assert.equal(clientHash("ip", " 203.0.113.7 "), expected);
        assert.notEqual(clientHash("ua", "203.0.113.7"), expected);
        assert.isNull(clientHash("ip", " "));
    });
});
