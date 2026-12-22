import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { randomBytes } from "node:crypto";

import { type DatasetSummary, EvalDataset, READ_VOLUMES, WRITE_VOLUMES } from "#database/seed_modules/eval/dataset";
import {
    EVAL_ACCESS,
    EVAL_MEMBERS,
    EVAL_ROLES,
    EVAL_SHOP_NAMES,
    type EvalRole,
    evalMemberEmail,
} from "#database/seed_modules/eval/fixtures";
import { isEvalSlug } from "#database/seed_modules/eval/guard";
import { deriveEvalToken, type EvalShopTokens, tokenKey } from "#database/seed_modules/eval/tokens";
import { AccountService } from "#services/accounts/account_service";
import { hashToken, personalTokenLastFour } from "#services/ai/tokens";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { runWithTenant } from "#services/tenant_context";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";

/** What building one eval shop produced. */
export interface BuiltEvalShop {
    slug: string;
    tenantId: number;
    summary: DatasetSummary;
    entry: EvalShopTokens;
}

/**
 * Tears down the eval shop `slug` if it exists. Every per-shop foreign key cascades except the billing
 * ones (`payments`, `invoices`), which are deleted first; then deleting the `tenants` row removes the
 * whole shop. Accounts are global and kept (the next build reattaches them).
 * Refuses any slug outside `eval-read` / `eval-write-<n>`.
 */
export async function deleteEvalShop(trx: TransactionClientContract, slug: string): Promise<boolean> {
    if (!isEvalSlug(slug)) throw new Error(`refusing to delete "${slug}": not an eval shop slug`);
    const existing = (await trx.from("tenants").where("slug", slug).first()) as { id: number | string } | null;
    if (!existing) return false;
    /** Billing rows keep a RESTRICT key to the tenant (money history is never cascaded away). */
    await trx.from("payments").where("tenant_id", existing.id).delete();
    await trx.from("invoices").where("tenant_id", existing.id).delete();
    /**
     * Memberships go before the tenant: their delete trigger remembers each member in
     * `deleted_admins`, which must still find the tenant row (and then cascades with it).
     */
    await trx.from("users").where("tenant_id", existing.id).whereIn("role", ["owner", "admin", "staff"]).delete();
    await trx.from("tenants").where("id", existing.id).delete();
    return true;
}

/**
 * The owner, admin and staff memberships with one personal grant + token per access level each
 * (`docs/mcp.md` §8.1). Tokens are derived from `MCP_EVAL_SECRET`, so only their hashes are stored.
 */
async function seedMembersAndTokens(
    trx: TransactionClientContract,
    tenantId: number,
    slug: string,
    ownerAccountId: number,
    ownerUserId: number,
    secret: string,
): Promise<Record<string, string>> {
    const now = DateTime.utc().toISO()!;
    const users: Record<EvalRole, { accountId: number; userId: number }> = {
        owner: { accountId: ownerAccountId, userId: ownerUserId },
    } as Record<EvalRole, { accountId: number; userId: number }>;
    for (const role of EVAL_ROLES) {
        if (role === "owner") continue;
        const account = await AccountService.upsertForSeed(
            {
                email: evalMemberEmail(slug, role),
                password: randomBytes(24).toString("base64url"),
                displayName: EVAL_MEMBERS[role].displayName,
            },
            trx,
        );
        const [row] = (await trx
            .table("users")
            .insert({ tenant_id: tenantId, account_id: account.accountId, role, locale: "fa", created_at: now, updated_at: now })
            .returning("id")) as Array<{ id: number | string }>;
        users[role] = { accountId: account.accountId, userId: Number(row!.id) };
    }

    const tokens: Record<string, string> = {};
    for (const role of EVAL_ROLES) {
        for (const access of EVAL_ACCESS) {
            const token = deriveEvalToken(secret, slug, role, access);
            const [grant] = (await trx
                .table("oauth_grants")
                .insert({
                    tenant_id: tenantId,
                    account_id: users[role].accountId,
                    user_id: users[role].userId,
                    kind: "personal",
                    client_id: null,
                    access,
                    name: `eval ${role} ${access}`,
                    created_at: now,
                    updated_at: now,
                    last_used_at: now,
                })
                .returning("id")) as Array<{ id: number | string }>;
            await trx.table("mcp_personal_tokens").insert({
                tenant_id: tenantId,
                grant_id: grant!.id,
                token_hash: hashToken(token),
                last_four: personalTokenLastFour(token),
                expires_at: null,
                created_at: now,
            });
            tokens[tokenKey(role, access)] = token;
        }
    }
    return tokens;
}

/**
 * Builds (or rebuilds from scratch) one eval shop: delete the old tenant, provision a new one on the
 * `scale` plan, add the members and their tokens, then the deterministic dataset — all in one
 * `postgres_admin` transaction, so a failure leaves the previous shop untouched.
 */
export async function buildEvalShop(opts: {
    slug: string;
    kind: "read" | "write";
    seed: number;
    secret: string;
    now?: DateTime;
}): Promise<BuiltEvalShop> {
    const now = opts.now ?? DateTime.utc();
    const built = await db.connection("postgres_admin").transaction(async (trx) => {
        await deleteEvalShop(trx, opts.slug);
        const provisioned = await new TenantProvisioningService().provisionInTrx(trx, {
            slug: opts.slug,
            name: EVAL_SHOP_NAMES[opts.kind],
            planKey: "scale",
            currencyCode: "IRR",
            ownerResolution: "seed",
            ownerEmail: evalMemberEmail(opts.slug, "owner"),
            ownerPassword: randomBytes(24).toString("base64url"),
            ownerDisplayName: EVAL_MEMBERS.owner.displayName,
            billing: { setupFee: 0 },
        });
        const tenantId = provisioned.id;
        return runWithTenant(BigInt(tenantId), trx, async () => {
            const tokens = await seedMembersAndTokens(
                trx,
                tenantId,
                opts.slug,
                provisioned.ownerAccountId,
                provisioned.ownerUserId,
                opts.secret,
            );
            const volumes = opts.kind === "read" ? READ_VOLUMES : WRITE_VOLUMES;
            const summary = await new EvalDataset(trx, tenantId, opts.seed, volumes, now, opts.slug).run();
            return { tenantId, tokens, summary };
        });
    });
    await invalidateTenantResolution();
    return {
        slug: opts.slug,
        tenantId: built.tenantId,
        summary: built.summary,
        entry: {
            kind: opts.kind,
            tenant_id: built.tenantId,
            name: EVAL_SHOP_NAMES[opts.kind],
            seeded_at: now.toUTC().toISO()!,
            tokens: built.tokens,
        },
    };
}
