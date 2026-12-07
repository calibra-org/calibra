import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

/** A tool as the server lists it (the parts the runner needs). */
export interface ListedTool {
    name: string;
    description?: string;
    inputSchema: Record<string, unknown>;
    readOnly: boolean;
}

export interface McpSession {
    client: Client;
    tools: ListedTool[];
    instructions: string | undefined;
    close(): Promise<void>;
}

/** Connects to the MCP server with a bearer token (a personal token) and lists its tools. */
export async function connect(url: string, token: string): Promise<McpSession> {
    const client = new Client({ name: "raayti-mcp-evals", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(url), { authProvider: { token: async () => token } });
    await client.connect(transport);
    const tools: ListedTool[] = [];
    let cursor: string | undefined;
    do {
        const page = await client.listTools(cursor === undefined ? undefined : { cursor });
        for (const tool of page.tools) {
            tools.push({
                name: tool.name,
                description: tool.description,
                inputSchema: tool.inputSchema as Record<string, unknown>,
                readOnly: tool.annotations?.readOnlyHint === true,
            });
        }
        cursor = page.nextCursor;
    } while (cursor);
    return { client, tools, instructions: client.getInstructions(), close: () => client.close() };
}

/** Reachability: connect with a read token and list tools, or explain what is wrong. */
export async function checkReachable(url: string, token: string): Promise<{ tools: string[] }> {
    try {
        const session = await connect(url, token);
        const names = session.tools.map((tool) => tool.name);
        await session.close();
        return { tools: names };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`MCP server at ${url} is not reachable: ${message}.${reachabilityHint(message)}`);
    }
}

/** What to try for a connection error. */
function reachabilityHint(message: string): string {
    if (/certificate|self[- ]signed|UNABLE_TO_VERIFY/i.test(message)) {
        return " The spin's Caddy CA is not trusted: pass --ca <root.crt> or set NODE_EXTRA_CA_CERTS.";
    }
    if (/ENOTFOUND|ECONNREFUSED/i.test(message)) return " Is the spin running with --with-mcp?";
    if (/401|403|unauthor/i.test(message))
        return " The eval token was refused: re-seed, and check MCP_EVAL_SECRET matches the seed's.";
    return "";
}
