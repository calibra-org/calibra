import { createHash, randomBytes } from "node:crypto";

import { TeamErrors } from "#exceptions/team_error";
import { isReauthPurpose, REAUTH_PURPOSE_PATTERN, type ReauthPurpose } from "#services/auth/reauth_purpose";
import { ephemeralStore } from "#services/ephemeral_store";

export { isReauthPurpose, REAUTH_PURPOSE_PATTERN, type ReauthPurpose };

/** How long a re-auth token lives (`docs/multi-workspace.md` §4.2: five minutes, single use). */
export const REAUTH_TTL_SECONDS = 300;
const PREFIX = "rat_";

type Id = bigint | number | string;

/**
 * Whether a token issued for `issued` may be consumed for `wanted`. An AI purpose on either side needs
 * an exact match; a token without a purpose serves every non-AI consumer; otherwise the purposes must
 * be equal or the consumer must not ask for one.
 */
function purposeMatches(issued: string | null, wanted: ReauthPurpose | null): boolean {
    if (issued?.startsWith("ai.") || wanted?.startsWith("ai.")) return issued === wanted;
    return issued === null || wanted === null || issued === wanted;
}

function key(token: string): string {
    return `staff:reauth:${createHash("sha256").update(token, "utf8").digest("hex")}`;
}

/**
 * Fresh-password proof for the two owner decisions that cannot be undone from the shop admin:
 * closing the shop and handing it to someone else (`docs/multi-workspace.md` §4.2). The account's
 * hash is not readable on a tenant request (column grants) and a tenant request must not wait on a
 * second connection, so the password is checked first on the tenant-less `POST /staff/auth/reauth`,
 * which answers a `rat_` token. The token is stored hashed in the ephemeral store (Redis outside
 * Japa) for five minutes, bound to the account and to the `act_` token that asked for it, and
 * consumed in one step (`GETDEL`) by the shop route.
 *
 * A token may carry a purpose (`docs/mcp.md` §7.3): the AI approvals, the consent to an unverified
 * app with read-write, a personal token and "disconnect all" each ask for their own
 * ({@link REAUTH_PURPOSE_PATTERN}), and their consumers accept nothing else. A token issued without a
 * purpose keeps working for the existing consumers (team changes, closing the shop, the password).
 */
export const ReauthService = {
    /**
     * Mints a re-auth token for `accountId` and the calling access token, optionally for one
     * `purpose`. Without a purpose the token serves any non-AI consumer (team, shop, password).
     */
    async issue(
        accountId: Id,
        accessTokenId: Id,
        purpose: ReauthPurpose | null = null,
    ): Promise<{ token: string; expiresIn: number }> {
        const token = `${PREFIX}${randomBytes(32).toString("base64url")}`;
        await ephemeralStore.put(
            key(token),
            JSON.stringify({ account: String(accountId), token: String(accessTokenId), purpose }),
            REAUTH_TTL_SECONDS,
        );
        return { token, expiresIn: REAUTH_TTL_SECONDS };
    },

    /**
     * Consumes `token` for `accountId` + `accessTokenId`, or throws 403 `E_REAUTH_REQUIRED` (missing,
     * expired, spent, or minted for another account or another session). A token is spent even when
     * the binding does not match, so a stolen one cannot be retried.
     */
    async consume(
        token: string | null | undefined,
        accountId: Id,
        accessTokenId: Id | null | undefined,
        purpose: ReauthPurpose | null = null,
    ): Promise<void> {
        if (typeof token !== "string" || !token.startsWith(PREFIX) || token.length > 128) throw TeamErrors.reauthRequired();
        const raw = await ephemeralStore.take(key(token));
        if (!raw) throw TeamErrors.reauthRequired();
        let bound: { account?: string; token?: string; purpose?: string | null };
        try {
            bound = JSON.parse(raw) as { account?: string; token?: string; purpose?: string | null };
        } catch {
            throw TeamErrors.reauthRequired();
        }
        if (bound.account !== String(accountId) || accessTokenId === null || accessTokenId === undefined) {
            throw TeamErrors.reauthRequired();
        }
        if (bound.token !== String(accessTokenId)) throw TeamErrors.reauthRequired();
        if (!purposeMatches(bound.purpose ?? null, purpose)) throw TeamErrors.reauthRequired();
    },
};
