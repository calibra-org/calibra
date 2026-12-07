/**
 * Transcript redaction (`docs/mcp.md` §8.6): MCP tokens and handles, refresh tokens, reauth proofs
 * and Anthropic keys never reach a file the runner writes.
 */
const PATTERNS: readonly RegExp[] = [
    /raayti_mpt_[A-Za-z0-9]+/g,
    /\bmat_[A-Za-z0-9_-]+/g,
    /\bmrt_[A-Za-z0-9_-]+/g,
    /\bmga_[A-Za-z0-9_-]+/g,
    /\brat_[A-Za-z0-9_-]+/g,
    /sk-ant-[A-Za-z0-9_-]+/g,
];

/** `text` with every secret replaced by `<prefix>…[redacted]`. */
export function redact(text: string): string {
    let out = text;
    for (const pattern of PATTERNS) {
        out = out.replace(pattern, (match) => `${match.slice(0, match.indexOf("_") + 1 || 7)}[redacted]`);
    }
    return out;
}

/** Deep-redacts a JSON-able value. */
export function redactValue<T>(value: T): T {
    return JSON.parse(redact(JSON.stringify(value))) as T;
}
