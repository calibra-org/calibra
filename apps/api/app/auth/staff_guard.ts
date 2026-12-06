import { errors, symbols } from "@adonisjs/auth";
import type { AccessToken, AccessTokensGuard, AccessTokensLucidUserProvider } from "@adonisjs/auth/access_tokens";
import type { AuthClientResponse, GuardContract } from "@adonisjs/auth/types";
import { Secret } from "@adonisjs/core/helpers";
import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import Account from "#models/account";
import User from "#models/user";
import { impersonationOf } from "#services/auth/impersonation";
import { ephemeralStore } from "#services/ephemeral_store";
import { tenantRequestStats } from "#services/platform/tenant_request_stats";
import { maybeTenantContext } from "#services/tenant_context";
import { TenantNotFoundException } from "#services/tenant_not_found";

/** Seconds a "seen today" marker lives (one UTC day). */
const SEEN_TTL_SECONDS = 86_400;

/** The bearer prefix of a global staff account token. */
export const ACCOUNT_TOKEN_PREFIX = "act_";

/**
 * A 401 rendered by Adonis' bearer-token JSON renderer (`{ errors: [{ message }] }`, localized):
 * a driver name without a renderer would answer a bare string instead.
 */
function unauthorized(): InstanceType<typeof errors.E_UNAUTHORIZED_ACCESS> {
    return new errors.E_UNAUTHORIZED_ACCESS("Unauthorized access", { guardDriverName: "access_tokens" });
}

/** `admin_seen:<tenant>:<account>:<yyyymmdd>` (§3.13). */
export function adminSeenKey(tenantId: bigint | number, accountId: bigint | number, at = new Date()): string {
    const day = at.toISOString().slice(0, 10).replaceAll("-", "");
    return `admin_seen:${String(tenantId)}:${String(accountId)}:${day}`;
}

/**
 * The guard's user: the membership row with its verified token, the exact type the `api` tokens guard
 * yields, so `ctx.auth.user` stays one type (not a union of overload sets) whichever guard ran.
 */
type ApiTokensGuard = AccessTokensGuard<AccessTokensLucidUserProvider<"accessTokens", typeof User>>;
export type StaffUser = ReturnType<ApiTokensGuard["getUserOrFail"]>;

/**
 * The `staff` guard (`docs/multi-workspace.md` §2.3): authenticates a shop-admin request by a global
 * account token (`Bearer act_…`) and resolves the caller's **membership** in the request's shop.
 * Its user type is `User`, the membership row, so `ctx.auth.user` stays `User` across every
 * controller, the bouncer, the limiters and the audit log.
 *
 * Every request:
 *  1. no `Bearer act_…` → 401 (a shopper `oat_` token never authenticates here);
 *  2. the token is verified on the request transaction (`RequestAccessTokensProvider`); invalid,
 *     expired or a malformed impersonation marker → 401;
 *  3. the account (public columns only) must exist and not be deactivated → else 401;
 *  4. a tenant context is required: mounting the guard on a tenant-less route is a programming
 *     error → 500;
 *  5. the membership is re-read with an **explicit** `tenant_id` filter (never trusting RLS: Japa
 *     runs as a superuser), live and in a member role;
 *  6. no membership, or an impersonation token pinned to another shop → the shared 404
 *     (`tenantNotFound`), byte-identical to an unknown shop;
 *  7. the membership becomes `ctx.auth.user`, with the token on `currentAccessToken`; once per
 *     (shop, account, UTC day) the admin-login counter and `users.last_login_at` are bumped on the
 *     request transaction.
 *
 * Nothing is cached and nothing about the shop or role rides the token, so a removal or demotion takes
 * effect on the next request.
 */
export class StaffGuard implements GuardContract<StaffUser> {
    declare [symbols.GUARD_KNOWN_EVENTS]: {};

    /**
     * Named after Adonis' bearer-token driver on purpose: the authenticator hands it to its 401 as
     * `guardDriverName`, and only a known driver gets the JSON `{ errors: [{ message }] }` renderer.
     */
    readonly driverName = "access_tokens";
    authenticationAttempted = false;
    isAuthenticated = false;
    declare user: ApiTokensGuard["user"];
    /** The account behind {@link user}. */
    account?: Account;
    /** The verified `act_` token. */
    accessToken?: AccessToken;

    constructor(private readonly ctx: HttpContext) {}

    getUserOrFail(): StaffUser {
        if (!this.user) throw unauthorized();
        return this.user;
    }

    async check(): Promise<boolean> {
        try {
            await this.authenticate();
            return true;
        } catch (error) {
            if (error instanceof errors.E_UNAUTHORIZED_ACCESS) return false;
            throw error;
        }
    }

    async authenticate(): Promise<StaffUser> {
        if (this.authenticationAttempted) return this.getUserOrFail();
        this.authenticationAttempted = true;

        const [type, raw] = this.ctx.request.header("authorization", "")!.split(" ");
        if (!type || type.toLowerCase() !== "bearer" || !raw || !raw.startsWith(ACCOUNT_TOKEN_PREFIX)) throw unauthorized();

        const store = maybeTenantContext();
        if (!store) {
            throw new Error("The staff guard needs a tenant context: it is mounted on a tenant-less route");
        }
        const trx = await store.ensure();
        if (trx.connectionName !== "postgres") {
            throw new Error(`The staff guard runs only on the shared database, not on ${trx.connectionName} (§3.12)`);
        }

        const token = await Account.accessTokens.verify(new Secret(raw));
        if (!token) throw unauthorized();
        const pin = impersonationOf(token);
        if (pin === "malformed") throw unauthorized();

        const account = await Account.query({ client: trx })
            .apply((scopes) => scopes.summary())
            .where("id", String(token.tokenableId))
            .first();
        if (!account || account.deactivatedAt) throw unauthorized();

        const membership = (await User.query({ client: trx })
            .where("tenant_id", String(store.tenantId))
            .where("account_id", String(account.id))
            .whereIn("role", [...MEMBER_ROLES])
            .whereNull("deleted_at")
            .first()) as User | null;
        if (!membership) throw new TenantNotFoundException();
        if (pin !== null && BigInt(pin.tenantId) !== store.tenantId) throw new TenantNotFoundException();

        membership.currentAccessToken = token;
        const user = membership as unknown as StaffUser;
        this.user = user as ApiTokensGuard["user"];
        this.account = account;
        this.accessToken = token;
        this.isAuthenticated = true;
        await this.recordActivity(user, store.tenantId, trx);
        return user;
    }

    /**
     * Activity bookkeeping (§3.13): the first request of a (shop, account, UTC day) counts one admin
     * login for the health score and stamps the membership's `last_login_at`, on the request
     * transaction (the GUC is set there; after commit a FORCE-RLS update would match nothing). An
     * impersonating operator is not the member, so it never counts. A rolled-back request loses that
     * day's bookkeeping, which is fine for an activity hint.
     */
    private async recordActivity(
        membership: User,
        tenantId: bigint,
        trx: Awaited<ReturnType<NonNullable<ReturnType<typeof maybeTenantContext>>["ensure"]>>,
    ): Promise<void> {
        if (impersonationOf(membership.currentAccessToken) !== null) return;
        let first = false;
        try {
            first = await ephemeralStore.setOnce(adminSeenKey(tenantId, Number(membership.accountId)), SEEN_TTL_SECONDS);
        } catch (error) {
            logger.warn({ err: error }, "staff guard: activity marker unavailable");
            return;
        }
        if (!first) return;
        const now = DateTime.utc();
        await trx
            .from("users")
            .where("id", String(membership.id))
            .where("tenant_id", String(tenantId))
            .update({ last_login_at: now.toJSDate() });
        membership.lastLoginAt = now;
        tenantRequestStats.recordAdminLogin(Number(tenantId));
    }

    /**
     * Japa's `.withGuard("staff").loginAs(member)`: mints an account token for the membership's
     * account (optionally with abilities and options, e.g. an impersonation pin) and returns it as a
     * bearer header.
     */
    async authenticateAsClient(
        user: User,
        abilities?: string[],
        options?: { expiresIn?: string | number; name?: string },
    ): Promise<AuthClientResponse> {
        if (user.accountId === null || user.accountId === undefined) {
            throw new Error("staff guard: loginAs needs a membership with an account");
        }
        const account = await Account.findOrFail(user.accountId);
        const token = await Account.accessTokens.create(account, abilities, options);
        return { headers: { authorization: `Bearer ${token.value!.release()}` } };
    }
}
