/**
 * Whether a membership role may use the admin. Mirrors the API's `admin_middleware` (a live `owner`
 * or `admin` membership) until the account-based sign-in and the role matrix replace this per-host
 * session. Every admin entry point that reads `/auth/me` (the authenticated layout's
 * `requireSession` and the console's impersonation landing) gates on this one rule so they cannot
 * drift apart.
 */
export function canUseAdminPanel(role: string | null | undefined): boolean {
    return role === "owner" || role === "admin";
}
