import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import type { LucidRow } from "@adonisjs/lucid/types/model";

import { isMemberRole } from "#authz/roles";
import type User from "#models/user";
import { maybeTenantContext } from "#services/tenant_context";

type Id = bigint | number | string | null | undefined;

/** The parts of a `users` row {@link ActorDirectory.attachUsers} reads and stamps. */
type ActorRow = Pick<User, "id" | "tenantId" | "role" | "$extras">;

/** How a person who acted is named, and the email behind the name (their account's, for a member). */
export interface ActorLabel {
    label: string | null;
    email: string | null;
    /** The display name alone (member, then account), never derived from an email; `null` without one. */
    name: string | null;
}

/** `$extras` keys {@link ActorDirectory.attach} stamps on a preloaded member actor. */
const EMAIL_EXTRA = "account_email";
const LABEL_EXTRA = "actor_label";

function client(explicit?: QueryClientContract): QueryClientContract {
    return explicit ?? maybeTenantContext()?.trx ?? db.connection("postgres_admin");
}

/**
 * Actor names for audit, history, notes, media and editor locks (`docs/multi-workspace.md` §3.5).
 * A membership row has no email since the cutover, so readers that fell back to `users.email` read
 * the account instead: `coalesce(u.display_name, a.display_name, a.email)`, joining `accounts` on
 * the columns the runtime role may read, then `deleted_admins` for removed members.
 */
export const ActorDirectory = {
    /** Labels per user id in one shop. Ids that match nobody are absent. */
    async labels(tenantId: Id, userIds: Id[], explicitClient?: QueryClientContract): Promise<Map<number, ActorLabel>> {
        const wanted = [...new Set(userIds.filter((id) => id !== null && id !== undefined).map(Number))];
        const out = new Map<number, ActorLabel>();
        if (wanted.length === 0 || tenantId === null || tenantId === undefined) return out;
        const conn = client(explicitClient);
        const live = (await conn
            .from("users as u")
            .leftJoin("accounts as a", "a.id", "u.account_id")
            .where("u.tenant_id", String(tenantId))
            .whereIn("u.id", wanted)
            .select(
                "u.id",
                conn.raw(
                    "coalesce(nullif(trim(u.display_name), ''), nullif(trim(a.display_name), ''), a.email, u.email) as label",
                ),
                conn.raw("coalesce(a.email, u.email) as email"),
                conn.raw("coalesce(nullif(trim(u.display_name), ''), nullif(trim(a.display_name), '')) as name"),
            )) as Array<{ id: number | string; label: string | null; email: string | null; name: string | null }>;
        for (const row of live) out.set(Number(row.id), { label: row.label, email: row.email, name: row.name });
        const missing = wanted.filter((id) => !out.has(id));
        if (missing.length > 0) {
            const gone = (await conn
                .from("deleted_admins")
                .where("tenant_id", String(tenantId))
                .whereIn("user_id", missing)
                .select("user_id", "display_name", "email")) as Array<{
                user_id: number | string;
                display_name: string | null;
                email: string | null;
            }>;
            for (const row of gone) {
                const name = row.display_name?.trim() || null;
                out.set(Number(row.user_id), { label: name ?? row.email, email: row.email, name });
            }
        }
        return out;
    },

    /**
     * After `.preload(relation)` on a `belongsTo(User)`: stamps each preloaded **member** actor with its
     * account email and label (`$extras`), read back by {@link actorEmail} / {@link actorLabel}. The
     * row itself is never changed, so nothing can save an email onto a membership row.
     */
    async attach<T extends LucidRow>(rows: T[], relation: string): Promise<void> {
        const actors = rows
            .map((row) => (row.$preloaded as Record<string, unknown>)[relation] as User | null | undefined)
            .filter((user): user is User => !!user) as ActorRow[];
        await this.attachUsers(actors);
    },

    /** {@link ActorDirectory.attach} for users already in hand (`$extras` stamped on member rows only). */
    async attachUsers(users: Array<ActorRow | null | undefined>): Promise<void> {
        const members = users.filter(
            (user): user is ActorRow => !!user && isMemberRole(user.role) && user.$extras?.[EMAIL_EXTRA] === undefined,
        );
        if (members.length === 0) return;
        const byTenant = new Map<number, ActorRow[]>();
        for (const user of members) byTenant.set(Number(user.tenantId), [...(byTenant.get(Number(user.tenantId)) ?? []), user]);
        for (const [tenantId, group] of byTenant) {
            const labels = await this.labels(
                tenantId,
                group.map((user) => user.id),
            );
            for (const user of group) {
                const label = labels.get(Number(user.id));
                user.$extras[EMAIL_EXTRA] = label?.email ?? null;
                user.$extras[LABEL_EXTRA] = label?.label ?? null;
            }
        }
    },
};

/** The email of an actor: the account's for a member (once {@link ActorDirectory.attach} ran), else the row's. */
export function actorEmail(user: Pick<User, "email" | "$extras"> | null | undefined): string | null {
    if (!user) return null;
    const extra = user.$extras?.[EMAIL_EXTRA] as string | null | undefined;
    return extra ?? (typeof user.email === "string" ? user.email : null);
}

/** What to call an actor: display name, else the account (or row) email. */
export function actorLabel(user: Pick<User, "displayName" | "email" | "$extras"> | null | undefined): string | null {
    if (!user) return null;
    const extra = user.$extras?.[LABEL_EXTRA] as string | null | undefined;
    return user.displayName?.trim() || extra || actorEmail(user);
}
