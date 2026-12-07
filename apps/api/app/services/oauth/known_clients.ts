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

/**
 * The reviewed copy of each known client's CIMD document, byte for byte what its URL served when the
 * entry was added. The authorization server uses it only when the live fetch fails: claude.ai answers
 * requests from Iranian addresses with a redirect, so a server hosted in Iran can never read Claude
 * Code's document live. A successful live fetch always wins, so a client that changes its document is
 * still read fresh wherever it can be reached. Every copy must pass the same validation as a live
 * document and list only redirect URIs of its {@link KNOWN_CLIENTS} entry (unit-tested).
 */
export const KNOWN_CLIENT_DOCUMENTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = Object.freeze({
    "https://claude.ai/oauth/claude-code-client-metadata": Object.freeze({
        client_id: "https://claude.ai/oauth/claude-code-client-metadata",
        client_name: "Claude Code",
        client_uri: "https://claude.ai",
        redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
    }),
});

/** The reviewed copy of a known client's CIMD document, or `null` for any other URL. */
export function knownClientDocument(clientId: string): Readonly<Record<string, unknown>> | null {
    return Object.hasOwn(KNOWN_CLIENT_DOCUMENTS, clientId) ? KNOWN_CLIENT_DOCUMENTS[clientId]! : null;
}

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
