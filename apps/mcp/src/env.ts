import { z } from "zod";

/**
 * The validated environment of `apps/mcp` (`docs/mcp.md` §2.2). Parsed once at boot; a bad value
 * stops the process before it listens, so a misconfigured deploy never serves.
 */

const MIN_SECRET_BYTES = 32;

/** A base64url secret of at least 32 decoded bytes. */
const secret = (name: string) =>
    z
        .string()
        .min(1, `${name} is required`)
        .refine((value) => Buffer.from(value, "base64url").length >= MIN_SECRET_BYTES, {
            message: `${name} must be at least ${MIN_SECRET_BYTES} bytes, base64url`,
        });

/** An absolute http(s) URL without a trailing slash. */
const origin = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ""));

/** A comma-separated list, trimmed, empties dropped; `undefined` when unset or empty. */
const csv = z
    .string()
    .optional()
    .transform((value) => {
        const list = (value ?? "")
            .split(",")
            .map((entry) => entry.trim().toLowerCase())
            .filter((entry) => entry.length > 0);
        return list.length > 0 ? list : undefined;
    });

/** Browser origins the MCP endpoint accepts by default (hostnames, never origins). */
export const DEFAULT_ALLOWED_ORIGIN_HOSTNAMES = [
    "claude.ai",
    "chatgpt.com",
    "www.cursor.com",
    "vscode.dev",
    "insiders.vscode.dev",
];

const schema = z.object({
    PORT: z.coerce.number().int().min(1).max(65_535).default(3004),
    HOST: z.string().default("0.0.0.0"),
    MCP_PUBLIC_URL: origin,
    MCP_API_BASE_URL: origin,
    MCP_SERVICE_SECRET: secret("MCP_SERVICE_SECRET"),
    MCP_REQUEST_STATE_KEY: secret("MCP_REQUEST_STATE_KEY"),
    MCP_ADMIN_ORIGIN: origin,
    MCP_ALLOWED_HOSTNAMES: csv,
    MCP_ALLOWED_ORIGIN_HOSTNAMES: csv,
    MCP_GRANT_CALLS_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(60),
    MCP_GRANT_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
});

/** The parsed environment, with the list defaults resolved. */
export interface McpEnv {
    port: number;
    host: string;
    publicUrl: string;
    /** `<MCP_PUBLIC_URL>/mcp`: the canonical resource every token is bound to. */
    resourceUrl: string;
    apiBaseUrl: string;
    serviceSecret: string;
    requestStateKey: string;
    adminOrigin: string;
    allowedHostnames: string[];
    allowedOriginHostnames: string[];
    grantCallsPerMinute: number;
    grantConcurrency: number;
    logLevel: "debug" | "info" | "warn" | "error" | "silent";
}

/** Parse `source` (default `process.env`); throws one readable error listing every bad key. */
export function parseEnv(source: Record<string, string | undefined> = process.env): McpEnv {
    const parsed = schema.safeParse(source);
    if (!parsed.success) {
        const problems = parsed.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`);
        throw new Error(`Invalid apps/mcp environment:\n- ${problems.join("\n- ")}`);
    }
    const env = parsed.data;
    return {
        port: env.PORT,
        host: env.HOST,
        publicUrl: env.MCP_PUBLIC_URL,
        resourceUrl: `${env.MCP_PUBLIC_URL}/mcp`,
        apiBaseUrl: env.MCP_API_BASE_URL,
        serviceSecret: env.MCP_SERVICE_SECRET,
        requestStateKey: env.MCP_REQUEST_STATE_KEY,
        adminOrigin: env.MCP_ADMIN_ORIGIN,
        allowedHostnames: env.MCP_ALLOWED_HOSTNAMES ?? [new URL(env.MCP_PUBLIC_URL).hostname],
        allowedOriginHostnames: env.MCP_ALLOWED_ORIGIN_HOSTNAMES ?? DEFAULT_ALLOWED_ORIGIN_HOSTNAMES,
        grantCallsPerMinute: env.MCP_GRANT_CALLS_PER_MINUTE,
        grantConcurrency: env.MCP_GRANT_CONCURRENCY,
        logLevel: env.LOG_LEVEL,
    };
}
