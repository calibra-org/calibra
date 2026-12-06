import { createHash, randomBytes } from "node:crypto";

import { TeamErrors } from "#exceptions/team_error";
import { ephemeralStore } from "#services/ephemeral_store";

/** How long a re-auth token lives (`docs/multi-workspace.md` §4.2: five minutes, single use). */
export const REAUTH_TTL_SECONDS = 300;
const PREFIX = "rat_";

type Id = bigint | number | string;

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
 */
export const ReauthService = {
    /** Mints a re-auth token for `accountId` and the calling access token. */
    async issue(accountId: Id, accessTokenId: Id): Promise<{ token: string; expiresIn: number }> {
        const token = `${PREFIX}${randomBytes(32).toString("base64url")}`;
        await ephemeralStore.put(
            key(token),
            JSON.stringify({ account: String(accountId), token: String(accessTokenId) }),
            REAUTH_TTL_SECONDS,
        );
        return { token, expiresIn: REAUTH_TTL_SECONDS };
    },

    /**
     * Consumes `token` for `accountId` + `accessTokenId`, or throws 403 `E_REAUTH_REQUIRED` (missing,
     * expired, spent, or minted for another account or another session). A token is spent even when
     * the binding does not match, so a stolen one cannot be retried.
     */
    async consume(token: string | null | undefined, accountId: Id, accessTokenId: Id | null | undefined): Promise<void> {
        if (typeof token !== "string" || !token.startsWith(PREFIX) || token.length > 128) throw TeamErrors.reauthRequired();
        const raw = await ephemeralStore.take(key(token));
        if (!raw) throw TeamErrors.reauthRequired();
        let bound: { account?: string; token?: string };
        try {
            bound = JSON.parse(raw) as { account?: string; token?: string };
        } catch {
            throw TeamErrors.reauthRequired();
        }
        if (bound.account !== String(accountId) || accessTokenId === null || accessTokenId === undefined) {
            throw TeamErrors.reauthRequired();
        }
        if (bound.token !== String(accessTokenId)) throw TeamErrors.reauthRequired();
    },
};
