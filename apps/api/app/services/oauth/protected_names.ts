import { foldSearchText } from "#services/search/text";

/**
 * Names an app that is not on the verified list may not use (`docs/mcp.md` §4.1.6): ours, and the
 * names of the AI hosts members trust. A DCR registration carrying one is refused
 * (`invalid_client_metadata`); an unverified CIMD document carrying one ends at the consent error page
 * (`impersonation_suspected`).
 */
export const PROTECTED_CLIENT_NAMES = [
    "raayti",
    "رایتی",
    "claude",
    "anthropic",
    "chatgpt",
    "openai",
    "codex",
    "cursor",
    "copilot",
    "github",
    "vscode",
] as const;

/**
 * The comparison form of a name: NFKC (full-width and compatibility letters), the Persian / Arabic
 * spelling fold of the search index, lower case, and every character that is not a letter or a digit
 * removed, so `C l a u d e`, `Claude-Code` and `ＣＬＡＵＤＥ` all read `claude…`.
 */
function compact(value: string): string {
    return foldSearchText(value.normalize("NFKC"))
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "");
}

const NEEDLES = PROTECTED_CLIENT_NAMES.map(compact);

/** Whether `name` contains a protected name once folded. */
export function containsProtectedName(name: string | null | undefined): boolean {
    if (!name) return false;
    const folded = compact(name);
    return NEEDLES.some((needle) => folded.includes(needle));
}
