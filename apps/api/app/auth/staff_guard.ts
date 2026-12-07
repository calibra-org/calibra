import { errors, symbols } from "@adonisjs/auth";
import type { AccessToken, AccessTokensGuard, AccessTokensLucidUserProvider } from "@adonisjs/auth/access_tokens";
import type { AuthClientResponse, GuardContract } from "@adonisjs/auth/types";
import { Secret } from "@adonisjs/core/helpers";
import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { AiErrors } from "#exceptions/ai_error";
import { sameSecret } from "#middleware/mcp_service_middleware";
import Account from "#models/account";
import User from "#models/user";
import { ASSERTION_PREFIX, MCP_HEADERS, verifyAssertion } from "#services/ai/assertion";
import type { GrantAccess, GrantKind, McpRequestContext } from "#services/ai/grant_types";
import { isMcpInternalPeer, mcpAssertionKey, mcpEnabled, mcpServiceSecret } from "#services/ai/mcp_config";
import { recordAssertionFailure } from "#services/ai/mcp_metrics";
import { effectiveGrantAccess, loadAiPolicy } from "#services/ai/policy_defaults";
import { trackMcpWrite } from "#services/ai/request_log";
import { recordSecurityEvent } from "#services/ai/security_events";
import { MCP_GRANT_IDLE_DAYS } from "#services/ai/tokens";
import { claimLastUsedWrite } from "#services/auth/access_tokens_provider";
import { impersonationOf } from "#services/auth/impersonation";
import { ephemeralStore } from "#services/ephemeral_store";
import { tenantRequestStats } from "#services/platform/tenant_request_stats";
import { maybeTenantContext, type TenantStore } from "#services/tenant_context";
import { TenantNotFoundException } from "#services/tenant_not_found";

/** The request transaction the guard reads on. */
type RequestTrx = Awaited<ReturnType<TenantStore["ensure"]>>;

/** The `oauth_grants` columns the `mga_` branch reads. */
interface GrantRow {
    id: number | string;
    kind: string;
    access: string;
    account_id: number | string;
    user_id: number | string;
    client_id: number | string | null;
    name: string;
    last_used_at: Date | string;
    revoked_at: Date | null;
}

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
        if (!type || type.toLowerCase() !== "bearer" || !raw) throw unauthorized();
        if (raw.startsWith(ASSERTION_PREFIX)) return this.authenticateGrant(raw);
        if (!raw.startsWith(ACCOUNT_TOKEN_PREFIX)) throw unauthorized();

        const { store, trx } = await this.requestTransaction();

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

    /** The request's tenant store and its transaction on the shared database (else a programming error). */
    private async requestTransaction(): Promise<{ store: TenantStore; trx: RequestTrx }> {
        const store = maybeTenantContext();
        if (!store) {
            throw new Error("The staff guard needs a tenant context: it is mounted on a tenant-less route");
        }
        const trx = await store.ensure();
        if (trx.connectionName !== "postgres") {
            throw new Error(`The staff guard runs only on the shared database, not on ${trx.connectionName} (§3.12)`);
        }
        return { store, trx };
    }

    /**
     * A refused grant request (`docs/mcp.md` §4.9.2, steps 1–3): the assertion-failure counter, a
     * throttled `assertion_rejected` security event, and the 401 (`E_MCP_GRANT_REVOKED` for a revoked
     * or idle grant or token).
     */
    private rejectGrant(reason: string, detail: { tenantId?: number; grantId?: number; revoked?: boolean } = {}): Error {
        recordAssertionFailure(reason);
        recordSecurityEvent({
            event: "assertion_rejected",
            reason,
            tenantId: detail.tenantId ?? null,
            grantId: detail.grantId ?? null,
            ip: this.ctx.request.request.socket?.remoteAddress ?? null,
            detail: { path: this.ctx.request.url() },
        });
        return detail.revoked ? AiErrors.grantRevoked() : unauthorized();
    }

    /**
     * The `mga_` branch (`docs/mcp.md` §4.9.2): a grant request from `apps/mcp`. In order:
     *  1. the raw socket peer (not `ip()`) is inside `MCP_INTERNAL_CIDR` and `X-Raayti-Mcp-Service`
     *     matches the service secret; the network, the secret and the MAC together are the gate;
     *  2. the assertion's MAC, version and window, its `tid` equal to the request's shop and its `rid`
     *     equal to `X-Raayti-Mcp-Request`;
     *  3. on the request transaction, with explicit id **and** tenant filters: the token row is live
     *     and belongs to the grant; the grant is live, not idle, and matches the claims; its client is
     *     not blocked;
     *  4. the account is not deactivated and its live membership is the grant's membership (else the
     *     shared 404);
     *  5. the AI policy: off → 403 `E_AI_DISABLED`; staff under `staff_mode: off` → 403
     *     `E_AI_STAFF_ACCESS`;
     *  6. `ctx.mcp` is set and the membership becomes `ctx.auth.user` (no token on
     *     `currentAccessToken`, no admin-login bookkeeping); the grant's `last_used_at` is bumped
     *     after the request moves on, at most once a minute.
     */
    private async authenticateGrant(raw: string): Promise<StaffUser> {
        const request = this.ctx.request;
        const secret = mcpServiceSecret();
        const key = mcpAssertionKey();
        if (!mcpEnabled() || secret === null || key === null) throw this.rejectGrant("mcp_disabled");
        if (!isMcpInternalPeer(request.request.socket?.remoteAddress)) throw this.rejectGrant("peer");
        if (!sameSecret(request.header(MCP_HEADERS.service), secret)) throw this.rejectGrant("secret");

        const verified = verifyAssertion(key, raw);
        if (!verified.ok) throw this.rejectGrant(verified.reason);
        const claims = verified.payload;
        const { store, trx } = await this.requestTransaction();
        if (!Number.isSafeInteger(claims.tid) || BigInt(claims.tid) !== store.tenantId) throw this.rejectGrant("tenant");
        const requestId = request.header(MCP_HEADERS.request);
        if (!requestId || claims.rid !== requestId) throw this.rejectGrant("request_id");
        const tool = request.header(MCP_HEADERS.tool)?.trim() ?? "";
        if (tool === "" || tool.length > 64) throw this.rejectGrant("headers");

        const tenantId = String(store.tenantId);
        const at = { tenantId: claims.tid, grantId: claims.gid };
        const now = Date.now();
        const tokenTable = claims.tk === "personal" ? "mcp_personal_tokens" : "oauth_access_tokens";
        const tokenRow = (await trx
            .from(tokenTable)
            .where("id", String(claims.tok))
            .where("tenant_id", tenantId)
            .select(claims.tk === "personal" ? ["grant_id", "expires_at"] : ["grant_id", "expires_at", "revoked_at"])
            .first()) as { grant_id: number | string; expires_at: Date | null; revoked_at?: Date | null } | null;
        if (!tokenRow || Number(tokenRow.grant_id) !== claims.gid) throw this.rejectGrant("token_unknown", at);
        if (tokenRow.revoked_at) throw this.rejectGrant("token_revoked", { ...at, revoked: true });
        if (tokenRow.expires_at && new Date(tokenRow.expires_at).getTime() <= now) {
            throw this.rejectGrant("token_expired", { ...at, revoked: true });
        }

        const grant = (await trx
            .from("oauth_grants")
            .where("id", String(claims.gid))
            .where("tenant_id", tenantId)
            .select("id", "kind", "access", "account_id", "user_id", "client_id", "name", "last_used_at", "revoked_at")
            .first()) as GrantRow | null;
        if (!grant) throw this.rejectGrant("grant_unknown", at);
        if (Number(grant.account_id) !== claims.aid || Number(grant.user_id) !== claims.uid) {
            throw this.rejectGrant("claims", at);
        }
        if (grant.revoked_at) throw this.rejectGrant("grant_revoked", { ...at, revoked: true });
        const lastUsed = new Date(grant.last_used_at).getTime();
        if (lastUsed < now - MCP_GRANT_IDLE_DAYS * 86_400_000) throw this.rejectGrant("idle_expired", { ...at, revoked: true });

        let clientName: string | null = null;
        if (grant.client_id !== null) {
            const client = (await trx
                .from("oauth_clients")
                .where("id", String(grant.client_id))
                .select("client_name", "blocked_at")
                .first()) as { client_name: string; blocked_at: Date | null } | null;
            if (!client || client.blocked_at) throw this.rejectGrant("client_blocked", { ...at, revoked: true });
            clientName = client.client_name;
        }

        const account = await Account.query({ client: trx })
            .apply((scopes) => scopes.summary())
            .where("id", String(grant.account_id))
            .first();
        if (!account || account.deactivatedAt) throw unauthorized();
        const membership = (await User.query({ client: trx })
            .where("tenant_id", tenantId)
            .where("account_id", String(account.id))
            .whereIn("role", [...MEMBER_ROLES])
            .whereNull("deleted_at")
            .first()) as User | null;
        if (!membership || Number(membership.id) !== Number(grant.user_id)) throw new TenantNotFoundException();

        const role = membership.role as MemberRole;
        const policy = await loadAiPolicy(trx, tenantId);
        if (!policy.enabled) throw AiErrors.disabled();
        if (role === "staff" && policy.staffMode === "off") throw AiErrors.staffAccess();

        const planId = request.header(MCP_HEADERS.plan)?.trim();
        const opHeader = request.header(MCP_HEADERS.op)?.trim();
        const op = opHeader !== undefined && /^\d{1,5}$/.test(opHeader) ? Number(opHeader) : -1;
        const access = grant.access as GrantAccess;
        const mcp: McpRequestContext = {
            grant: {
                id: Number(grant.id),
                kind: grant.kind as GrantKind,
                access,
                tenantId: claims.tid,
                accountId: Number(grant.account_id),
                userId: Number(grant.user_id),
                role,
                clientId: grant.client_id === null ? null : Number(grant.client_id),
                clientName: clientName ?? grant.name,
                tokenKind: claims.tk,
                tokenId: claims.tok,
            },
            effectiveAccess: effectiveGrantAccess(access, role, policy.staffMode),
            clientId: grant.client_id === null ? null : Number(grant.client_id),
            clientName: clientName ?? grant.name,
            tool,
            requestId,
            plan: planId ? { publicId: planId, op } : null,
            policy: {
                enabled: policy.enabled,
                staffMode: policy.staffMode,
                selfApprove: policy.selfApprove,
                unverifiedClients: policy.unverifiedClients,
                mediaImportHosts: policy.mediaImportHosts,
                budgets: policy.budgets,
            },
        };
        this.ctx.mcp = mcp;

        const user = membership as unknown as StaffUser;
        this.user = user as ApiTokensGuard["user"];
        this.account = account;
        this.isAuthenticated = true;
        this.touchGrant(Number(grant.id), tenantId, grant.last_used_at);
        return user;
    }

    /** Bumps the grant's idle clock after the request moves on, at most once a minute per grant (§3.2). */
    private touchGrant(grantId: number, tenantId: string, lastUsedAt: Date | string): void {
        if (!claimLastUsedWrite(`oauth_grants:${grantId}`, lastUsedAt)) return;
        trackMcpWrite("oauth_grants.last_used_at", () =>
            db
                .connection("postgres_admin")
                .from("oauth_grants")
                .where("id", grantId)
                .where("tenant_id", tenantId)
                .whereNull("revoked_at")
                .update({ last_used_at: new Date() }),
        );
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
