import { describe, expect, it } from "vitest";

import { sanitizeNext } from "./next-param";

describe("sanitizeNext", () => {
    it.each([
        ["/aurora/orders", "a shop page"],
        ["/aurora/orders/12?tab=notes", "a shop page with a query"],
        ["/aurora", "a shop root"],
        ["/en/aurora/orders", "a shop page behind a locale"],
        ["/shops", "the shops picker"],
        ["/shops/new", "create shop"],
        ["/account", "the account page"],
        ["/invite", "the accept-invite page"],
        ["/oauth/consent?request=mar_abc", "an AI app's consent page"],
        ["/en/account", "an account page behind a locale"],
    ])("keeps %s (%s)", (value) => {
        expect(sanitizeNext(value)).toBe(value);
    });

    it.each<[string | null, string]>([
        [null, "missing"],
        ["", "empty"],
        ["aurora/orders", "no leading slash"],
        ["https://evil.example/aurora", "absolute URL"],
        ["//evil.example/aurora", "protocol-relative"],
        ["/\\evil.example", "slash-backslash"],
        ["/aurora\\orders", "a backslash anywhere"],
        ["/aurora/\torders", "a tab"],
        ["/aurora/orders\r\nSet-Cookie: x", "CR/LF"],
        ["/aurora/%0aorders", "an encoded LF"],
        ["/aurora%2forders", "an encoded slash"],
        ["/aurora%5corders", "an encoded backslash"],
        ["/%2F%2Fevil.example", "an encoded protocol-relative"],
        ["/aurora/../api/impersonate", "a dot-dot segment"],
        ["/aurora/./orders", "a dot segment"],
        ["/aurora/%2e%2e/api", "an encoded dot-dot segment"],
        ["/api/signup-handoff?code=sgh_x", "the signup handoff"],
        ["/api/impersonate?token=act_x", "the impersonation landing"],
        ["/_next/static/x.js", "a Next asset"],
        ["/dev/ds", "the dev pages"],
        ["/login", "the login page"],
        ["/logout", "logout"],
        ["/en", "a bare locale"],
        ["/aurora/__transmit/events", "an SSE path"],
        ["/42/orders", "an all-digit slug"],
        ["/en/fa/orders", "a locale where the shop belongs"],
        ["/%E0%A4%A", "a malformed escape"],
        [`/${"a".repeat(3000)}`, "an oversized value"],
    ])("refuses %s (%s)", (value) => {
        expect(sanitizeNext(value)).toBe("/");
    });
});
