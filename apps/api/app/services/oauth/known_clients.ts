/**
 * The verified MCP clients (`docs/mcp.md` §4.1.6), reviewed like code: each entry maps one exact CIMD
 * `client_id` URL to the exact set of redirect URIs its document is expected to list. A client is
 * `verified` only when its `client_id` is a key here AND every redirect URI of its document is in
 * that entry's set. Hosts are never matched; DCR clients are never verified.
 *
 * Only documents fetched and checked at the time they were added are listed:
 *
 *  - Claude Code, fetched 2026-12-07: `client_name` "Claude Code", loopback redirects only,
 *    `token_endpoint_auth_method: none`.
 *
 * Not listed yet, because no document URL could be confirmed on 2026-12-07: the claude.ai / Claude
 * Desktop custom connector (expected redirect `https://claude.ai/api/mcp/auth_callback`), Codex,
 * Cursor, VS Code. They connect as unverified apps until an entry is added here.
 */
export const KNOWN_CLIENTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
    "https://claude.ai/oauth/claude-code-client-metadata": Object.freeze([
        "http://localhost/callback",
        "http://127.0.0.1/callback",
    ]),
});

/** Whether a CIMD client with this id and these redirect URIs is verified. */
export function isVerifiedClient(
    clientId: string,
    redirectUris: readonly string[],
    table: Readonly<Record<string, readonly string[]>> = KNOWN_CLIENTS,
): boolean {
    const expected = Object.hasOwn(table, clientId) ? table[clientId] : undefined;
    if (expected === undefined || redirectUris.length === 0) return false;
    return redirectUris.every((uri) => expected.includes(uri));
}
