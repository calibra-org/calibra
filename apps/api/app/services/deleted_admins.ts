import type { LucidRow } from "@adonisjs/lucid/types/model";

import User from "#models/user";
import { ActorDirectory } from "#services/members/actor_directory";
import { currentTrx } from "#services/tenant_context";

type Id = bigint | number | string | null | undefined;

/**
 * Hard-deleted memberships by their former user id, in the request's shop. Audit and history rows
 * keep the actor's id after the row is deleted; `deleted_admins` (filled by a trigger on `users`,
 * reading the email and name from the account) keeps the email and name behind it. Each entry is an
 * unsaved {@link User} carrying only `id`, `email`, `phone`, `displayName` and `role` (`admin`, a
 * member role), so the transformers that read a preloaded actor need no special case.
 */
export async function deletedAdminsById(ids: Id[]): Promise<Map<number, User>> {
    const wanted = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(Number))];
    if (wanted.length === 0) return new Map();
    const rows = (await currentTrx()
        .from("deleted_admins")
        .whereIn("user_id", wanted)
        .select("user_id", "tenant_id", "email", "phone", "display_name")) as Array<{
        user_id: number | string;
        tenant_id: number | string;
        email: string | null;
        phone: string | null;
        display_name: string | null;
    }>;
    const byId = new Map<number, User>();
    for (const row of rows) {
        const user = new User();
        user.id = Number(row.user_id);
        user.tenantId = Number(row.tenant_id);
        user.email = row.email;
        user.phone = row.phone;
        user.displayName = row.display_name;
        user.role = "admin";
        byId.set(Number(row.user_id), user);
    }
    return byId;
}

/**
 * After `.preload(relation)` on a `belongsTo(User)`: fill the relation of every row whose actor
 * account was deleted (foreign key set, nothing preloaded) from {@link deletedAdminsById}, and stamp
 * every live member actor with its account email and label (`ActorDirectory.attach`), since a
 * membership row carries no email.
 */
export async function withDeletedActors<T extends LucidRow>(
    rows: T[],
    foreignKey: keyof T & string,
    relation: string,
): Promise<T[]> {
    const missing = rows.filter((row) => row[foreignKey] !== null && row[foreignKey] !== undefined && !row.$preloaded[relation]);
    if (missing.length > 0) {
        const byId = await deletedAdminsById(missing.map((row) => row[foreignKey] as Id));
        for (const row of missing) {
            const actor = byId.get(Number(row[foreignKey]));
            if (actor) row.$setRelated(relation as never, actor as never);
        }
    }
    await ActorDirectory.attach(rows, relation);
    return rows;
}
