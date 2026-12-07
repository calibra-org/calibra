import { test } from "@japa/runner";

import { AI_POLICY_DEFAULTS } from "#services/ai/policy_defaults";
import { validateCimdDocument } from "#services/oauth/client_registry";
import { consentRefusal, maxConsentAccess, reauthForReadWrite, requestedAccessFromScope } from "#services/oauth/consent_policy";
import { isVerifiedClient, KNOWN_CLIENT_DOCUMENTS, KNOWN_CLIENTS } from "#services/oauth/known_clients";
import { containsProtectedName } from "#services/oauth/protected_names";
import { isAllowedRedirectUri, redirectHost, redirectUriMatches, withResponseParams } from "#services/oauth/redirect_rule";

test.group("oauth / redirect rule", () => {
    test("allows https, loopback http and reverse-DNS schemes; refuses the rest", ({ assert }) => {
        for (const uri of [
            "https://app.example/callback",
            "http://localhost/callback",
            "http://127.0.0.1:33418/callback",
            "http://[::1]:8080/cb",
            "com.example.app:/oauth",
        ]) {
            assert.isTrue(isAllowedRedirectUri(uri), uri);
        }
        for (const uri of [
            "javascript:alert(1)",
            "data:text/html,hi",
            "file:///etc/passwd",
            "http://app.example/callback",
            "myapp://callback",
            "https://user:pw@app.example/cb",
            "https://app.example/cb#frag",
            `https://app.example/${"a".repeat(2050)}`,
            "",
            42,
        ]) {
            assert.isFalse(isAllowedRedirectUri(uri), String(uri).slice(0, 40));
        }
    });

    test("matches exactly, and loopback on any port only", ({ assert }) => {
        const registered = ["https://app.example/cb", "http://127.0.0.1/callback"];
        assert.isTrue(redirectUriMatches(registered, "https://app.example/cb"));
        assert.isFalse(redirectUriMatches(registered, "https://app.example/cb/"));
        assert.isFalse(redirectUriMatches(registered, "https://app.example/cb?x=1"));
        assert.isFalse(redirectUriMatches(registered, "https://app.example:8443/cb"));
        assert.isFalse(redirectUriMatches(registered, "https://evil.example/cb"));
        assert.isTrue(redirectUriMatches(registered, "http://127.0.0.1:51234/callback"));
        assert.isFalse(redirectUriMatches(registered, "http://127.0.0.1:51234/other"));
        assert.isFalse(
            redirectUriMatches(registered, "http://localhost:51234/callback"),
            "another loopback host is not the same",
        );
    });

    test("response parameters and the shown host", ({ assert }) => {
        const url = new URL(
            withResponseParams("https://app.example/cb?keep=1", { code: "c", state: null, iss: "https://mcp.example" }),
        );
        assert.equal(url.searchParams.get("keep"), "1");
        assert.equal(url.searchParams.get("code"), "c");
        assert.isNull(url.searchParams.get("state"));
        assert.equal(redirectHost("http://127.0.0.1:5000/cb"), "127.0.0.1");
    });
});

test.group("oauth / protected names", () => {
    test("refuses ours and the AI hosts' names in any disguise", ({ assert }) => {
        for (const name of [
            "Claude",
            "Claude Code helper",
            "C l a u d e",
            "ＣＬＡＵＤＥ",
            "ChatGPT Plus",
            "my-openai-tool",
            "Raayti Sync",
            "رایتی",
            "GitHub Copilot",
            "anthropic",
        ]) {
            assert.isTrue(containsProtectedName(name), name);
        }
        for (const name of ["Shop Helper", "Inventory Bot", "دستیار فروشگاه", null, ""]) {
            assert.isFalse(containsProtectedName(name), String(name));
        }
    });

    test("the verified list matches by client id and redirect URIs", ({ assert }) => {
        const [url, uris] = Object.entries(KNOWN_CLIENTS)[0]!;
        assert.isTrue(isVerifiedClient(url, [...uris]));
        assert.isFalse(isVerifiedClient(url, [...uris, "https://evil.example/cb"]), "a changed redirect list is not verified");
        assert.isFalse(isVerifiedClient("https://other.example/meta.json", [...uris]));
    });

    test("every reviewed document copy is valid and lists only its entry's redirect URIs", ({ assert }) => {
        assert.sameMembers(Object.keys(KNOWN_CLIENT_DOCUMENTS), Object.keys(KNOWN_CLIENTS));
        for (const [url, raw] of Object.entries(KNOWN_CLIENT_DOCUMENTS)) {
            const doc = validateCimdDocument(url, raw);
            assert.isNotNull(doc, url);
            assert.isTrue(isVerifiedClient(url, doc!.redirectUris), url);
        }
    });
});

test.group("oauth / consent policy", () => {
    const policy = { ...AI_POLICY_DEFAULTS };

    test("a shop with no policy row gives staff read at most", ({ assert }) => {
        assert.equal(maxConsentAccess({ policy, role: "staff", verified: true, requested: "read_write" }), "read");
        assert.equal(
            consentRefusal({ policy, role: "staff", verified: true, requested: "read_write" }, "read_write")?.code,
            "E_AI_STAFF_ACCESS",
        );
        assert.isNull(consentRefusal({ policy, role: "staff", verified: true, requested: "read_write" }, "read"));
        assert.equal(maxConsentAccess({ policy, role: "owner", verified: true, requested: "read_write" }), "read_write");
    });

    test("access never exceeds the request", ({ assert }) => {
        assert.equal(maxConsentAccess({ policy, role: "owner", verified: true, requested: "read" }), "read");
        assert.equal(
            consentRefusal({ policy, role: "owner", verified: true, requested: "read" }, "read_write")?.code,
            "E_AI_ACCESS_ABOVE_REQUEST",
        );
    });

    test("unverified apps: role setting, staff read, and re-auth for read-write", ({ assert }) => {
        const subject = { policy, role: "owner" as const, verified: false, requested: "read_write" as const };
        assert.equal(maxConsentAccess(subject), "read_write");
        assert.isTrue(reauthForReadWrite(subject));
        assert.isFalse(reauthForReadWrite({ ...subject, verified: true }));
        assert.equal(maxConsentAccess({ ...subject, role: "staff" }), "none");
        assert.equal(consentRefusal({ ...subject, role: "staff" }, "read")?.code, "E_AI_UNVERIFIED_CLIENT");
        const all = { ...policy, unverifiedClients: "all" as const, staffMode: "read_write" as const };
        assert.equal(maxConsentAccess({ ...subject, policy: all, role: "staff" }), "read");
        assert.equal(maxConsentAccess({ ...subject, policy: { ...policy, unverifiedClients: "off" } }), "none");
    });

    test("AI off and staff off answer none", ({ assert }) => {
        assert.equal(
            maxConsentAccess({ policy: { ...policy, enabled: false }, role: "owner", verified: true, requested: "read" }),
            "none",
        );
        assert.equal(
            consentRefusal({ policy: { ...policy, enabled: false }, role: "owner", verified: true, requested: "read" }, "read")
                ?.code,
            "E_AI_DISABLED",
        );
        assert.equal(
            maxConsentAccess({ policy: { ...policy, staffMode: "off" }, role: "staff", verified: true, requested: "read" }),
            "none",
        );
    });

    test("scope to access", ({ assert }) => {
        assert.equal(requestedAccessFromScope("shop:read shop:write"), "read_write");
        assert.equal(requestedAccessFromScope("shop:read"), "read");
        assert.equal(requestedAccessFromScope(undefined), "read");
    });
});
