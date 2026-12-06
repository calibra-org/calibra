/**
 * Shop statuses as the switcher, the picker and the `/` resolver read them
 * (`docs/multi-workspace.md` §2.1). A suspended or archived shop answers 503 before auth, so it is
 * badged and never linked; anything else (active, a shop in maintenance or held for review) opens.
 */
export function isAvailableShopStatus(status: string | null | undefined): boolean {
    return status !== "suspended" && status !== "archived";
}
