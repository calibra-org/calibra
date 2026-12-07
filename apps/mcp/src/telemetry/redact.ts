/**
 * Redaction for every log line, trace attribute and error message `apps/mcp` writes (`docs/mcp.md`
 * §2.2, §4.9.1): credentials never reach a log, whatever field they hide in.
 */

/** Headers whose value is never logged. */
const SECRET_HEADERS = new Set(["authorization", "x-raayti-mcp-service", "cookie", "set-cookie", "proxy-authorization"]);

/**
 * Token shapes: client tokens (`mat_`, `mrt_`, `mac_`), personal tokens (`raayti_mpt_`), the internal
 * grant assertion (`mga_…` with its `.` MAC), re-auth tokens (`rat_`), account sessions (`act_`)
 * and Anthropic keys (`sk-ant-`).
 */
const TOKEN_PATTERN = /\b(?:raayti_mpt_|mga_|mat_|mrt_|mac_|rat_|act_|sk-ant-)[A-Za-z0-9_\-.]+/g;

/** Replace every token-shaped substring with its prefix and `[redacted]`. */
export function redactText(value: string): string {
    return value.replace(TOKEN_PATTERN, (match) => {
        const prefix = /^(raayti_mpt_|mga_|mat_|mrt_|mac_|rat_|act_|sk-ant-)/.exec(match)?.[1] ?? "";
        return `${prefix}[redacted]`;
    });
}

/** Whether a header name carries a secret. */
export function isSecretHeader(name: string): boolean {
    return SECRET_HEADERS.has(name.toLowerCase());
}

/**
 * A deep copy of `value` safe to log: secret headers and `token` / `secret` / `assertion` keys are
 * blanked, every string is passed through {@link redactText}. Cycles and depth past 8 are cut.
 */
export function redact(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
    if (typeof value === "string") return redactText(value);
    if (value === null || typeof value !== "object") return value;
    if (depth > 8 || seen.has(value)) return "[cut]";
    seen.add(value);
    if (value instanceof Error) {
        return { name: value.name, message: redactText(value.message) };
    }
    if (Array.isArray(value)) return value.map((entry) => redact(entry, depth + 1, seen));
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
        out[key] = isSecretKey(key) ? "[redacted]" : redact(entry, depth + 1, seen);
    }
    return out;
}

function isSecretKey(key: string): boolean {
    const lower = key.toLowerCase();
    return isSecretHeader(lower) || /(^|_)(token|secret|assertion|password|key)$/.test(lower);
}
