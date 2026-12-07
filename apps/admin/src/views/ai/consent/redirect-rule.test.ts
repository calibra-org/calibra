import { describe, expect, it } from "vitest";

import { isAllowedRedirectUri } from "./redirect-rule";

/** The consent page's check before navigating (`docs/mcp.md` §2.4, §4.1.6). */
describe("isAllowedRedirectUri", () => {
    it.each([
        "https://claude.ai/api/mcp/auth_callback?code=mac_x&state=s&iss=https%3A%2F%2Fmcp.raayti.com",
        "https://example.com/cb",
        "http://localhost:53682/callback?code=x",
        "http://127.0.0.1:8080/cb",
        "http://[::1]:9000/cb",
        "com.example.app:/oauth/callback?code=x",
        "com.example.app://callback",
    ])("allows %s", (uri) => {
        expect(isAllowedRedirectUri(uri)).toBe(true);
    });

    it.each([
        ["javascript:alert(1)", "a script URL"],
        ["JavaScript:alert(1)", "a script URL in mixed case"],
        ["data:text/html,<script>alert(1)</script>", "a data URL"],
        ["file:///etc/passwd", "a file URL"],
        ["http://example.com/cb", "plain http off loopback"],
        ["http://localhost.evil.com/cb", "a loopback lookalike"],
        ["myapp://callback", "a single-word custom scheme"],
        ["https://user:pass@example.com/cb", "userinfo"],
        ["https://user@example.com/cb", "a username"],
        ["https://example.com/cb#frag", "a fragment"],
        ["https://example.com/cb#", "an empty fragment"],
        [" https://example.com/cb", "leading whitespace"],
        ["https://exa\nmple.com/cb", "a newline"],
        ["/relative/path", "a relative path"],
        ["", "empty"],
        ["not a url", "garbage"],
    ])("refuses %s (%s)", (uri) => {
        expect(isAllowedRedirectUri(uri)).toBe(false);
    });
});
