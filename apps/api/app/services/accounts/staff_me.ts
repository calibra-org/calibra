import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";

import type { MemberRole } from "#authz/roles";
import type Account from "#models/account";
import { AccountDirectory } from "#services/accounts/account_directory";
import type { Impersonation } from "#services/auth/impersonation";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { BRANDING_GROUP } from "#services/storefront_branding_service";
import { staffAccountObject, type StaffAccountObject } from "#transformers/staff_account_transformer";

/** One shop the account belongs to, as the switcher shows it. */
export interface StaffMembershipView {
    membership_id: number;
    role: MemberRole;
    shop: { id: number; slug: string; name: string; logo: string | null; status: string };
}

/** `GET /api/v1/staff/me` (`docs/multi-workspace.md` §5.1). */
export interface StaffMeView {
    account: StaffAccountObject;
    memberships: StaffMembershipView[];
    pending_invitations: number;
    shops: { used: number; max: number };
    impersonated_by: number | null;
}

type CachedMe = Omit<StaffMeView, "account" | "impersonated_by">;

function admin() {
    return db.connection("postgres_admin");
}

/**
 * Logo URLs of several shops in two statements, on `postgres_admin` with explicit tenant filters
 * (this route has no tenant transaction): the branding `logo_media_id` setting, then the media rows.
 */
export async function shopLogos(tenantIds: number[]): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    if (tenantIds.length === 0) return out;
    const settings = (await admin()
        .from("settings")
        .whereIn("tenant_id", tenantIds.map(String))
        .where("group_key", BRANDING_GROUP)
        .where("key", "logo_media_id")
        .select("tenant_id", "value")) as Array<{ tenant_id: number | string; value: unknown }>;
    const wanted = settings
        .filter((row) => typeof row.value === "number" && Number.isFinite(row.value))
        .map((row) => ({ tenantId: Number(row.tenant_id), mediaId: row.value as number }));
    if (wanted.length === 0) return out;
    const media = (await admin()
        .from("media")
        .whereIn(
            "tenant_id",
            wanted.map((row) => String(row.tenantId)),
        )
        .whereIn(
            "id",
            wanted.map((row) => row.mediaId),
        )
        .select("tenant_id", "id", "url")) as Array<{ tenant_id: number | string; id: number | string; url: string | null }>;
    for (const row of wanted) {
        const hit = media.find((m) => Number(m.tenant_id) === row.tenantId && Number(m.id) === row.mediaId);
        if (hit?.url) out.set(row.tenantId, hit.url);
    }
    return out;
}

/** Live, unexpired invitations addressed to a **verified** email (0 while the email is unverified). */
async function pendingInvitations(account: Account): Promise<number> {
    if (!account.email || !account.emailVerifiedAt) return 0;
    const row = (await admin()
        .from("invitations")
        .where("email", String(account.email))
        .whereNull("accepted_at")
        .whereNull("revoked_at")
        .where("expires_at", ">", new Date())
        .count("* as n")
        .first()) as { n: number | string } | null;
    return Number(row?.n ?? 0);
}

async function compute(account: Account): Promise<CachedMe> {
    const memberships = await AccountDirectory.memberships(account.id);
    const logos = await shopLogos(memberships.map((m) => m.shop.id));
    const [pending, usage] = await Promise.all([pendingInvitations(account), AccountDirectory.shopUsage(account.id)]);
    return {
        memberships: memberships.map((m) => ({
            membership_id: m.membershipId,
            role: m.role,
            shop: { ...m.shop, logo: logos.get(m.shop.id) ?? null },
        })),
        pending_invitations: pending,
        shops: usage,
    };
}

/**
 * The account's cross-shop view, cached a minute per account under `account:<id>` (busted by
 * membership, profile and contact writes) and the tenant registry tag (busted by tenant renames and
 * status changes). Under a console impersonation token the answer is narrowed **after** the cache
 * read to the pinned shop alone, with no invitations and no cap meter: an operator never sees the
 * person's other shops.
 */
export async function staffMe(account: Account, impersonation: Impersonation | null): Promise<StaffMeView> {
    const cached = await cache.getOrSet({
        key: CacheKeys.staff.me(account.id),
        ttl: "60s",
        grace: false,
        tags: [CacheTags.staffAccount(account.id), CacheTags.tenants],
        factory: () => compute(account),
    });
    if (impersonation) {
        return {
            account: staffAccountObject(account),
            memberships: cached.memberships.filter((m) => m.shop.id === impersonation.tenantId),
            pending_invitations: 0,
            shops: { used: 0, max: 0 },
            impersonated_by: impersonation.operatorId,
        };
    }
    return { account: staffAccountObject(account), ...cached, impersonated_by: null };
}
