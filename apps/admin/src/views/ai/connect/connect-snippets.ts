/**
 * What the AI page tells a member to paste into each MCP client (`docs/mcp.md` §2.4, WP-11): the
 * shop's MCP address and, per client, the exact command or config for a sign-in (OAuth) connection
 * and for a personal token. Pure, so the address rule and every snippet are unit-tested.
 *
 * Tokens always travel through an environment variable (`RAAYTI_MCP_TOKEN`) or the client's own
 * secret prompt, never inline in a config file (`docs/mcp.md` WP-10/11).
 */

/** The clients the guide covers, in the order the tabs show them. */
export const AI_CLIENTS = ["claude", "claude_code", "chatgpt", "cursor", "vscode", "codex"] as const;
export type AiClient = (typeof AI_CLIENTS)[number];

/** Clients that can use a personal token (a header in their config). Claude and ChatGPT only sign in. */
export const TOKEN_CLIENTS = ["claude_code", "cursor", "vscode", "codex"] as const;
export type TokenClient = (typeof TOKEN_CLIENTS)[number];

/** The environment variable every token snippet reads. */
export const TOKEN_ENV = "RAAYTI_MCP_TOKEN";

/** The server's name inside each client's config. */
export const SERVER_NAME = "raayti";

/**
 * The MCP endpoint for the dashboard host this page was served from: the platform keeps the
 * dashboard on `dashboard.<domain>` and the MCP server on `mcp.<domain>` (any port carried over, so
 * a spin's `dashboard.<slug>.raayti.localhost:13xxx` maps to its `mcp.` twin). `null` when the host
 * has no `dashboard.` label (a bare `localhost:3001` dev server), so the page says so instead of
 * guessing.
 */
export function mcpServerUrl(host: string | null | undefined, proto: string | null | undefined): string | null {
    const value = (host ?? "").trim().toLowerCase();
    if (!value.startsWith("dashboard.")) return null;
    const rest = value.slice("dashboard.".length);
    if (rest === "" || !/^[a-z0-9.-]+(?::\d{1,5})?$/.test(rest)) return null;
    const scheme = proto?.split(",")[0]?.trim() === "http" ? "http" : "https";
    return `${scheme}://mcp.${rest}/mcp`;
}

export interface Snippet {
    /** The code shown. */
    code: string;
    /** Highlighting language. */
    language: "bash" | "json";
    /** What the block is: a terminal, or the config file it belongs in. */
    title: string;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** Sign-in snippets per client (Claude and ChatGPT are set up in their own settings, so they have none). */
export function oauthSnippets(url: string): Partial<Record<AiClient, Snippet[]>> {
    return {
        claude_code: [
            {
                title: "Terminal",
                language: "bash",
                code: `claude mcp add --transport http --scope user ${SERVER_NAME} ${url}`,
            },
        ],
        cursor: [{ title: "~/.cursor/mcp.json", language: "json", code: json({ mcpServers: { [SERVER_NAME]: { url } } }) }],
        vscode: [
            {
                title: "Terminal",
                language: "bash",
                code: `code --add-mcp '${JSON.stringify({ name: SERVER_NAME, type: "http", url })}'`,
            },
        ],
        codex: [
            {
                title: "Terminal",
                language: "bash",
                code: `codex mcp add ${SERVER_NAME} --url ${url}\ncodex mcp login ${SERVER_NAME}`,
            },
        ],
    };
}

/** Where the token lives: the shell profile, so no config file ever holds it. */
export function tokenEnvSnippet(): Snippet {
    return {
        title: "~/.bashrc · ~/.zshrc",
        language: "bash",
        code: `export ${TOKEN_ENV}="raayti_mpt_…"`,
    };
}

/** Personal-token snippets per client: the token rides an `Authorization` header read from the environment. */
export function tokenSnippets(url: string): Record<TokenClient, Snippet[]> {
    return {
        claude_code: [
            {
                title: ".mcp.json",
                language: "json",
                code: json({
                    mcpServers: {
                        [SERVER_NAME]: { type: "http", url, headers: { Authorization: `Bearer \${${TOKEN_ENV}}` } },
                    },
                }),
            },
        ],
        cursor: [
            {
                title: "~/.cursor/mcp.json",
                language: "json",
                code: json({
                    mcpServers: { [SERVER_NAME]: { url, headers: { Authorization: `Bearer \${env:${TOKEN_ENV}}` } } },
                }),
            },
        ],
        vscode: [
            {
                title: ".vscode/mcp.json",
                language: "json",
                code: json({
                    inputs: [{ type: "promptString", id: "raayti-token", description: "Raayti MCP token", password: true }],
                    servers: {
                        [SERVER_NAME]: { type: "http", url, headers: { Authorization: "Bearer ${input:raayti-token}" } },
                    },
                }),
            },
        ],
        codex: [
            {
                title: "Terminal",
                language: "bash",
                code: `codex mcp add ${SERVER_NAME} --url ${url} --bearer-token-env-var ${TOKEN_ENV}`,
            },
        ],
    };
}

/** Cursor's one-click install link (`cursor://…/mcp/install`): the server config, base64-encoded. */
export function cursorInstallLink(url: string): string {
    const config = Buffer.from(JSON.stringify({ url }), "utf8").toString("base64");
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(config)}`;
}

/** VS Code's one-click install link (`vscode:mcp/install?<config>`). */
export function vscodeInstallLink(url: string): string {
    return `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: SERVER_NAME, type: "http", url }))}`;
}
