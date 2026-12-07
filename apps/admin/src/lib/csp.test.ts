import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, createNonce, isConsentPath } from "./csp";

/** The admin's CSP (`docs/multi-workspace.md` §2.2): one origin holds every shop's session. */
const directives = (policy: string) => new Map(policy.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)] as const));

describe("contentSecurityPolicy", () => {
    it("runs only nonce'd scripts and what they load, with no eval in production", () => {
        const script = directives(contentSecurityPolicy("abc123", false)).get("script-src");
        expect(script).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
        expect(script).not.toContain("'unsafe-inline'");
    });

    it("allows eval in development only", () => {
        expect(directives(contentSecurityPolicy("n", true)).get("script-src")).toContain("'unsafe-eval'");
    });

    it.each([
        ["object-src", ["'none'"]],
        ["base-uri", ["'none'"]],
        ["frame-ancestors", ["'self'"]],
        ["form-action", ["'self'"]],
    ])("locks %s", (name, value) => {
        expect(directives(contentSecurityPolicy("n", false)).get(name)).toEqual(value);
    });
});

describe("the AI consent page", () => {
    it("is never framed", () => {
        const policy = directives(contentSecurityPolicy("n", false, { frameAncestors: "'none'" }));
        expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
        expect(policy.get("form-action")).toEqual(["'self'"]);
    });

    it.each([
        ["/oauth/consent", true],
        ["/en/oauth/consent", true],
        ["/oauth/consent/", true],
        ["/oauth", false],
        ["/aurora/oauth/consent", false],
        ["/oauth/consentx", false],
    ])("%s is the consent page: %s", (pathname, expected) => {
        expect(isConsentPath(pathname)).toBe(expected);
    });
});

describe("createNonce", () => {
    it("is 16 random bytes in base64, fresh each call", () => {
        const a = createNonce();
        expect(atob(a)).toHaveLength(16);
        expect(createNonce()).not.toBe(a);
    });
});
