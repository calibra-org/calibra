import hash from "@adonisjs/core/services/hash";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { randomBytes } from "node:crypto";

/**
 * The account conversion (`docs/multi-workspace.md` §3.10), run by migration
 * `1750045500000_convert_staff_to_accounts` and by `tests/functional/foundation/account_conversion.spec.ts`
 * on exactly the same code. It runs on `postgres_admin` (RLS bypassed) and moves password hashes with
 * the query builder only: a hash assigned through `Account.save()` would be hashed a second time.
 *
 * Nothing is live, so every staff row is spin, demo or staging data the team made, and grouping by
 * email cannot hand a real person's shops to someone else. No email is marked verified, so a converted
 * email grants nothing until its owner proves it.
 *
 * Rules:
 * 1. Staff rows are `role <> 'customer'` without an account yet, soft-deleted ones included.
 * 2. Rows with an email group by lowercased email. Email-less rows group by normalised phone; such a
 *    group joins the one email group whose rows carry that phone, if exactly one does. A group that
 *    would put two rows of one shop on one account aborts the conversion, naming the rows.
 * 3. `email` = the group's email. `phone` = the phone of the most recently used row that has one,
 *    kept only when no other group claims it; a phone-only group always keeps its phone (its only
 *    handle), and the email groups that also claimed it lose it. `phone_verified_at` = the signup's
 *    verification time when the phone is the one a completed signup of one of the group's shops
 *    verified by OTP; `email_verified_at` is always NULL.
 * 4. Password hash, display name, locale and avatar come from the most recently used row
 *    (`last_login_at DESC NULLS LAST, id DESC`); the other rows' passwords are discarded.
 * 5. Every staff row is linked, then the role mapping (per shop, the lowest-id live `admin` becomes
 *    `owner` unless the shop has one already; every other admin stays `admin`), then every staff row
 *    loses its email, phone, password hash and email verification.
 * 6. Staff `oat_` tokens and unused user-keyed staff reset / invite tokens are deleted.
 * 7. `tenants.created_by_account_id` = the primary owner's account for self-serve shops
 *    (`attributes ? 'signup'`); console-provisioned shops stay NULL.
 */

interface StaffRow {
    id: number;
    tenant_id: number;
    email: string | null;
    phone: string | null;
    password_hash: string | null;
    display_name: string | null;
    locale: string | null;
    avatar: unknown;
    last_login_at: Date | string | null;
}

export interface AccountConversionCounts {
    staffRows: number;
    accounts: number;
    mergedByEmail: number;
    mergedByPhone: number;
    singletons: number;
    phonesDropped: number;
    owners: number;
}

/** Thrown when a group would hold two memberships of one shop. */
export class AccountConversionConflict extends Error {
    constructor(readonly rows: Array<{ tenantId: number; userIds: number[] }>) {
        super(
            `account conversion aborted: rows of one shop would share an account (${rows
                .map((row) => `tenant ${row.tenantId}: users ${row.userIds.join(", ")}`)
                .join("; ")}); fix them by hand (on a spin: re-seed)`,
        );
        this.name = "AccountConversionConflict";
    }
}

/** Same rules as `normalizeIranianMobile` (`#services/messaging/phone`), inlined so the conversion never drifts. */
export function conversionPhone(input: string | null): string | null {
    if (!input) return null;
    let digits = input
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[\s\-().]/g, "");
    if (digits.startsWith("+")) digits = digits.slice(1);
    if (!/^\d+$/.test(digits)) return input.trim().slice(0, 20) || null;
    if (digits.startsWith("0098")) digits = digits.slice(4);
    else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    if (!/^9\d{9}$/.test(digits)) return input.trim().slice(0, 20) || null;
    return `0${digits}`;
}

function usedAt(row: StaffRow): number {
    if (row.last_login_at === null) return Number.NEGATIVE_INFINITY;
    return new Date(row.last_login_at).getTime();
}

/** Most recently used first: `last_login_at DESC NULLS LAST, id DESC`. */
function byRecentUse(a: StaffRow, b: StaffRow): number {
    const diff = usedAt(b) - usedAt(a);
    if (diff !== 0 && !Number.isNaN(diff)) return diff;
    return b.id - a.id;
}

interface Group {
    email: string | null;
    rows: StaffRow[];
    kind: "email" | "phone";
}

export async function runAccountConversion(client: QueryClientContract): Promise<AccountConversionCounts> {
    const rows = (
        (await client
            .from("users")
            .whereNot("role", "customer")
            .whereNull("account_id")
            .orderBy("id", "asc")
            .select(
                "id",
                "tenant_id",
                "email",
                "phone",
                "password_hash",
                "display_name",
                "locale",
                "avatar",
                "last_login_at",
            )) as Array<Record<string, unknown>>
    ).map((row): StaffRow => ({
        id: Number(row.id),
        tenant_id: Number(row.tenant_id),
        email: typeof row.email === "string" && row.email.trim() !== "" ? row.email.trim().toLowerCase() : null,
        phone: conversionPhone(typeof row.phone === "string" ? row.phone : null),
        password_hash: (row.password_hash as string | null) ?? null,
        display_name: (row.display_name as string | null) ?? null,
        locale: (row.locale as string | null) ?? null,
        avatar: row.avatar ?? null,
        last_login_at: (row.last_login_at as Date | string | null) ?? null,
    }));

    const emailGroups = new Map<string, Group>();
    const phoneGroups = new Map<string, Group>();
    for (const row of rows) {
        if (row.email) {
            const group = emailGroups.get(row.email) ?? { email: row.email, rows: [], kind: "email" as const };
            group.rows.push(row);
            emailGroups.set(row.email, group);
        } else if (row.phone) {
            const group = phoneGroups.get(row.phone) ?? { email: null, rows: [], kind: "phone" as const };
            group.rows.push(row);
            phoneGroups.set(row.phone, group);
        }
    }

    let mergedByPhone = 0;
    const groups: Group[] = [...emailGroups.values()];
    for (const [phone, group] of phoneGroups) {
        const carriers = [...emailGroups.values()].filter((g) => g.rows.some((row) => row.phone === phone));
        if (carriers.length === 1) {
            carriers[0].rows.push(...group.rows);
            mergedByPhone += group.rows.length;
        } else {
            groups.push(group);
        }
    }

    const conflicts: Array<{ tenantId: number; userIds: number[] }> = [];
    for (const group of groups) {
        const perTenant = new Map<number, number[]>();
        for (const row of group.rows) perTenant.set(row.tenant_id, [...(perTenant.get(row.tenant_id) ?? []), row.id]);
        for (const [tenantId, userIds] of perTenant) if (userIds.length > 1) conflicts.push({ tenantId, userIds });
    }
    if (conflicts.length > 0) throw new AccountConversionConflict(conflicts);

    for (const group of groups) group.rows.sort(byRecentUse);

    /** Phone candidates: a phone-only group's own phone, else the most recently used row's that has one. */
    const candidate = new Map<Group, string | null>();
    for (const group of groups) {
        candidate.set(group, group.rows.find((row) => row.phone !== null)?.phone ?? null);
    }
    const claims = new Map<string, Group[]>();
    for (const [group, phone] of candidate) if (phone) claims.set(phone, [...(claims.get(phone) ?? []), group]);
    let phonesDropped = 0;
    for (const [, claimants] of claims) {
        if (claimants.length < 2) continue;
        const keeper = claimants.find((g) => g.kind === "phone") ?? null;
        for (const group of claimants) {
            if (group === keeper) continue;
            candidate.set(group, null);
            phonesDropped += 1;
        }
    }

    const verifiedPhones = await signupVerifiedPhones(client);
    const now = new Date();
    const accountOf = new Map<number, number>();
    let mergedByEmail = 0;
    let singletons = 0;

    for (const group of groups) {
        const primary = group.rows[0];
        const phone = candidate.get(group) ?? null;
        const tenants = new Set(group.rows.map((row) => row.tenant_id));
        let phoneVerifiedAt: Date | null = null;
        if (phone) {
            for (const signup of verifiedPhones.get(phone) ?? []) {
                if (tenants.has(signup.tenantId)) {
                    phoneVerifiedAt = signup.at;
                    break;
                }
            }
        }
        if (group.rows.length === 1) singletons += 1;
        else if (group.kind === "email") mergedByEmail += group.rows.length - 1;

        const inserted = await client
            .insertQuery()
            .table("accounts")
            .insert({
                email: group.email,
                phone,
                password_hash: primary.password_hash ?? (await hash.make(randomBytes(24).toString("base64url"))),
                display_name: primary.display_name ?? group.rows.find((row) => row.display_name)?.display_name ?? null,
                locale: primary.locale ?? "fa",
                avatar: primary.avatar === null ? null : JSON.stringify(primary.avatar),
                email_verified_at: null,
                phone_verified_at: phoneVerifiedAt,
                last_login_at: group.rows.find((row) => row.last_login_at !== null)?.last_login_at ?? null,
                created_at: now,
                updated_at: now,
            })
            .returning(["id"]);
        const accountId = Number((inserted[0] as { id: number | string }).id);
        for (const row of group.rows) accountOf.set(row.id, accountId);
    }

    for (const [userId, accountId] of accountOf) {
        await client.from("users").where("id", userId).update({ account_id: accountId });
    }

    const promoted = await client.rawQuery(`
        UPDATE users SET role = 'owner', updated_at = now()
        WHERE id IN (
            SELECT DISTINCT ON (u.tenant_id) u.id FROM users u
            WHERE u.role = 'admin' AND u.deleted_at IS NULL
              AND NOT EXISTS (
                  SELECT 1 FROM users o WHERE o.tenant_id = u.tenant_id AND o.role = 'owner' AND o.deleted_at IS NULL
              )
            ORDER BY u.tenant_id, u.id ASC
        )
    `);

    await client.rawQuery(`
        UPDATE users SET email = NULL, phone = NULL, password_hash = NULL, email_verified_at = NULL
        WHERE role <> 'customer' AND (email IS NOT NULL OR phone IS NOT NULL OR password_hash IS NOT NULL OR email_verified_at IS NOT NULL)
    `);

    await client.rawQuery(`DELETE FROM auth_access_tokens WHERE tokenable_id IN (SELECT id FROM users WHERE role <> 'customer')`);
    await client.rawQuery(
        `DELETE FROM password_reset_tokens WHERE used_at IS NULL AND user_id IN (SELECT id FROM users WHERE role <> 'customer')`,
    );

    await client.rawQuery(`
        UPDATE tenants t SET created_by_account_id = o.account_id
        FROM (
            SELECT DISTINCT ON (u.tenant_id) u.tenant_id, u.account_id FROM users u
            WHERE u.role = 'owner' AND u.deleted_at IS NULL AND u.account_id IS NOT NULL
            ORDER BY u.tenant_id, u.id ASC
        ) o
        WHERE o.tenant_id = t.id AND t.attributes -> 'signup' IS NOT NULL AND t.created_by_account_id IS NULL
    `);

    return {
        staffRows: rows.length,
        accounts: groups.length,
        mergedByEmail,
        mergedByPhone,
        singletons,
        phonesDropped,
        owners: Number((promoted as { rowCount?: number }).rowCount ?? 0),
    };
}

/** Phones a completed self-serve signup verified by OTP, with the shop it created and when. */
async function signupVerifiedPhones(client: QueryClientContract): Promise<Map<string, Array<{ tenantId: number; at: Date }>>> {
    const rows = (await client
        .from("signups as s")
        .leftJoin("signup_verifications as v", "v.id", "s.verification_id")
        .where("s.status", "completed")
        .whereNotNull("s.tenant_id")
        .select("s.phone", "s.tenant_id", client.raw("coalesce(v.consumed_at, s.created_at) as verified_at"))) as Array<{
        phone: string;
        tenant_id: number | string;
        verified_at: Date | string;
    }>;
    const out = new Map<string, Array<{ tenantId: number; at: Date }>>();
    for (const row of rows) {
        const phone = conversionPhone(row.phone);
        if (!phone) continue;
        out.set(phone, [...(out.get(phone) ?? []), { tenantId: Number(row.tenant_id), at: new Date(row.verified_at) }]);
    }
    return out;
}
