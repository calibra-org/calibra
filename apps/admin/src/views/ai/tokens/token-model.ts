import type { AiAccess, AiPolicy, PersonalTokenLifetime } from "#/lib/queries/ai";
import type { MemberRole } from "#/lib/shop/capabilities";

/**
 * Pure rules of the personal-token form (`docs/mcp.md` §4.3). The API re-checks every one of them;
 * the form only avoids offering what would be refused.
 */

export const TOKEN_NAME_MAX = 120;

/** The lifetime select's values: days, or `never` (until revoked). */
export type LifetimeChoice = "7" | "30" | "90" | "365" | "never";

export const LIFETIME_CHOICES: readonly LifetimeChoice[] = ["7", "30", "90", "365", "never"];

/** The default: 90 days, the same as the idle switch-off, so a forgotten token does not live forever. */
export const DEFAULT_LIFETIME: LifetimeChoice = "90";

export function lifetimeDays(choice: LifetimeChoice): PersonalTokenLifetime {
    return choice === "never" ? null : (Number(choice) as Exclude<PersonalTokenLifetime, null>);
}

/**
 * The access levels a member may give a token. Owners and admins get both; staff get what the
 * owner's staff mode allows; nobody gets any while AI is off. An unknown policy (still loading, or
 * an older API) offers both and lets the API decide.
 */
export function tokenAccessOptions(role: MemberRole, policy: AiPolicy | undefined): AiAccess[] {
    if (policy === undefined) return ["read", "read_write"];
    if (!policy.enabled) return [];
    if (role !== "staff") return ["read", "read_write"];
    if (policy.staff_mode === "off") return [];
    return policy.staff_mode === "read" ? ["read"] : ["read", "read_write"];
}

export type TokenFormProblem = "nameRequired" | "nameTooLong" | "accessRequired" | "proofRequired";

/** The first problem with the form, or `null` when it can be sent. */
export function tokenFormProblem(input: { name: string; access: AiAccess | null; proofEmpty: boolean }): TokenFormProblem | null {
    const name = input.name.trim();
    if (name.length === 0) return "nameRequired";
    if (name.length > TOKEN_NAME_MAX) return "nameTooLong";
    if (input.access === null) return "accessRequired";
    if (input.proofEmpty) return "proofRequired";
    return null;
}
