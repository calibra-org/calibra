import { describe, expect, it } from "vitest";

import {
    accessOptions,
    blockedReason,
    CONSENT_REQUEST_RE,
    type ConsentClient,
    consentErrorKind,
    consentReauthPurpose,
    type ConsentShop,
    defaultAccess,
    initialShop,
    lookupFailure,
    needsReauth,
    shownWarnings,
} from "./consent-model";

const verified: ConsentClient = { name: "Claude", verified: true, kind: "cimd", redirect_host: "claude.ai", warnings: [] };
const unverified: ConsentClient = {
    name: "My tool",
    verified: false,
    kind: "dcr",
    redirect_host: "127.0.0.1",
    warnings: ["new_client", "unverified_client", "loopback_only", "from_the_future"],
};

function shop(overrides: Partial<ConsentShop> = {}): ConsentShop {
    return {
        slug: "aurora",
        name: "Aurora",
        role: "owner",
        ai_enabled: true,
        max_access: "read_write",
        reauth_for_read_write: false,
        existing_connection: false,
        ...overrides,
    };
}

describe("the consent request handle", () => {
    it("matches a 32-character base64url mar_ handle only", () => {
        expect(CONSENT_REQUEST_RE.test(`mar_${"a".repeat(32)}`)).toBe(true);
        expect(CONSENT_REQUEST_RE.test(`mar_${"A-_9".repeat(8)}`)).toBe(true);
        expect(CONSENT_REQUEST_RE.test(`mar_${"a".repeat(31)}`)).toBe(false);
        expect(CONSENT_REQUEST_RE.test(`mar_${"a".repeat(33)}`)).toBe(false);
        expect(CONSENT_REQUEST_RE.test(`mpl_${"a".repeat(32)}`)).toBe(false);
        expect(CONSENT_REQUEST_RE.test(`mar_${"a".repeat(31)}/`)).toBe(false);
    });
});

describe("error pages and lookups", () => {
    it.each([
        ["invalid_client", "invalid_client"],
        ["invalid_redirect_uri", "invalid_redirect_uri"],
        ["client_blocked", "client_blocked"],
        ["impersonation_suspected", "impersonation_suspected"],
        ["<script>", "unknown"],
        ["", "unknown"],
    ])("%s reads as %s", (raw, kind) => {
        expect(consentErrorKind(raw)).toBe(kind);
    });

    it("maps 404 / 410 / 409 and lets anything else through", () => {
        expect(lookupFailure(404)).toEqual({ kind: "notFound" });
        expect(lookupFailure(410)).toEqual({ kind: "expired" });
        expect(lookupFailure(409)).toEqual({ kind: "used" });
        expect(lookupFailure(500)).toBeNull();
        expect(lookupFailure(401)).toBeNull();
    });

    it("words known warnings in a fixed order and skips unknown ones", () => {
        expect(shownWarnings(unverified)).toEqual(["unverified_client", "loopback_only", "new_client"]);
        expect(shownWarnings(verified)).toEqual([]);
    });
});

describe("shop and access choice", () => {
    it("explains why a shop cannot be chosen", () => {
        expect(blockedReason(shop())).toBeNull();
        expect(blockedReason(shop({ max_access: "none", ai_enabled: false }))).toBe("aiOff");
        expect(blockedReason(shop({ max_access: "none", role: "staff" }))).toBe("role");
    });

    it("starts on the first shop that can connect", () => {
        const blocked = shop({ slug: "kasra", max_access: "none" });
        expect(initialShop([blocked, shop({ slug: "mehr" })])?.slug).toBe("mehr");
        expect(initialShop([blocked])).toBeNull();
        expect(initialShop([])).toBeNull();
    });

    it("never offers more than the shop's max access", () => {
        expect(accessOptions(shop())).toEqual(["read", "read_write"]);
        expect(accessOptions(shop({ max_access: "read" }))).toEqual(["read"]);
        expect(accessOptions(shop({ max_access: "none" }))).toEqual([]);
        expect(accessOptions(null)).toEqual([]);
    });

    it("preselects read for an unverified app and the most allowed for a verified one", () => {
        expect(defaultAccess(shop(), verified)).toBe("read_write");
        expect(defaultAccess(shop(), unverified)).toBe("read");
        expect(defaultAccess(shop({ max_access: "read" }), verified)).toBe("read");
        expect(defaultAccess(shop({ max_access: "none" }), verified)).toBeNull();
    });

    it("asks for re-auth for read-write when the API says so or the app is unverified", () => {
        expect(needsReauth(shop(), "read_write", verified)).toBe(false);
        expect(needsReauth(shop({ reauth_for_read_write: true }), "read_write", verified)).toBe(true);
        expect(needsReauth(shop(), "read_write", unverified)).toBe(true);
        expect(needsReauth(shop(), "read", unverified)).toBe(false);
        expect(needsReauth(null, "read_write", unverified)).toBe(false);
    });

    it("binds the re-auth to the request", () => {
        expect(consentReauthPurpose(`mar_${"a".repeat(32)}`)).toBe(`ai.consent:mar_${"a".repeat(32)}`);
    });
});
