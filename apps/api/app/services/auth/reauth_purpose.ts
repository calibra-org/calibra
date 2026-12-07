/**
 * Purposes a re-auth token can be bound to (`docs/mcp.md` §7.3): `team` and `shop` for the existing
 * owner decisions, and the AI decisions, each bound to its own subject (`ai.approve:<mpl_…>`,
 * `ai.consent:<mar_…>`) or kind (`ai.token`, `ai.disconnect_all`).
 */
export const REAUTH_PURPOSE_PATTERN =
    /^(team|shop|ai\.(approve:mpl_[A-Za-z0-9_-]{22}|consent:mar_[A-Za-z0-9_-]{32}|token|disconnect_all))$/;

export type ReauthPurpose =
    | "team"
    | "shop"
    | `ai.approve:mpl_${string}`
    | `ai.consent:mar_${string}`
    | "ai.token"
    | "ai.disconnect_all";

/** Whether `value` is a purpose {@link REAUTH_PURPOSE_PATTERN} accepts. */
export function isReauthPurpose(value: unknown): value is ReauthPurpose {
    return typeof value === "string" && REAUTH_PURPOSE_PATTERN.test(value);
}
