/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import { impersonationUrl } from "./impersonation";

describe("impersonationUrl", () => {
    it("opens the grant's impersonate_url with the token, on the one admin host", () => {
        expect(
            impersonationUrl({ token: { value: "act_abc" }, impersonate_url: "https://admin.raayti.com/api/impersonate" }),
        ).toBe("https://admin.raayti.com/api/impersonate?token=act_abc");
    });

    it("keeps a spin's port and encodes the token", () => {
        expect(
            impersonationUrl({
                token: { value: "act_a+b/c=" },
                impersonate_url: "https://admin.dev.raayti.localhost:13143/api/impersonate",
            }),
        ).toBe("https://admin.dev.raayti.localhost:13143/api/impersonate?token=act_a%2Bb%2Fc%3D");
    });
});
