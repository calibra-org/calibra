/**
 * Reading OAuth request bodies (`application/x-www-form-urlencoded`, JSON also accepted, `docs/mcp.md`
 * §4.1.3): a parameter counts only when it appears once as a non-empty string (RFC 6749 §3.2: a
 * repeated parameter is an invalid request, so an array is treated as missing).
 */
export function formField(body: Record<string, unknown>, key: string): string | null {
    const value = body[key];
    return typeof value === "string" && value.length > 0 && value.length <= 4096 ? value : null;
}
