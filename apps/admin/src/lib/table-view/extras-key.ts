/**
 * Value identity for a `useTableView` extras parser map: its keys and their defaults. nuqs parsers
 * are rebuilt from the same factories on every render, so two maps with the same keys and defaults
 * parse the URL identically — and the hook can keep one `query`, one extras snapshot and one set of
 * mutators instead of minting new ones whenever a page passes a fresh literal.
 */
export function extrasIdentityKey(extras: Record<string, { defaultValue: unknown }> | undefined): string {
    if (extras === undefined) return "";
    return JSON.stringify(Object.entries(extras).map(([key, parser]) => [key, parser.defaultValue ?? null]));
}
