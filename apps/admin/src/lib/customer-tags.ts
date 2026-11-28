/**
 * Mirrors the API's `normalizeTagName` (trim, lowercase, whitespace → `-`) so the panel can match
 * a typed tag against stored tag names before calling the per-customer detach endpoint, which
 * takes a tag id rather than a name.
 */
export function normalizeTagName(raw: string): string {
    return raw.trim().toLowerCase().replace(/\s+/g, "-");
}

/** Comma-separated operator input → unique, normalised, non-empty tag names (order kept). */
export function parseTagInput(input: string): string[] {
    const seen = new Set<string>();
    for (const part of input.split(/[,،]/)) {
        const name = normalizeTagName(part);
        if (name.length > 0) seen.add(name);
    }
    return [...seen];
}
