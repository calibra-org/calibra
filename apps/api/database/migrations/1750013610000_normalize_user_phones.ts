import { BaseSchema } from "@adonisjs/lucid/schema";

/** Same rules as `normalizeIranianMobile` (`#services/messaging/phone`), inlined so the migration never drifts. */
function localMobile(input: string): string | null {
    let digits = input
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[\s\-().]/g, "");
    if (digits.startsWith("+")) digits = digits.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith("0098")) digits = digits.slice(4);
    else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    if (!/^9\d{9}$/.test(digits)) return null;
    return `0${digits}`;
}

/**
 * One account per phone per shop. `users_tenant_phone_unique (tenant_id, phone)` already exists,
 * but it compares the stored text: a number saved as `+98912…` by one path and `0912…` by another
 * was two accounts for one person, and a phone verified at checkout could miss its own account. The
 * OTP endpoints now store and look up the local form (`09xxxxxxxxx`); this rewrites existing shopper
 * and staff phones to it.
 *
 * Duplicates are handled without merging or deleting anything: within a shop, when several users
 * reduce to the same number, a row that already has the canonical spelling keeps it; otherwise the
 * oldest live user (lowest id, not soft-deleted first) takes it. The others keep their old spelling
 * — still unique, still visible to the shop's staff (who can merge customers in the admin), and no
 * longer matched by phone sign-in. Unparseable numbers (foreign, landline) are left untouched.
 *
 * `down` is a no-op: the old spellings are not recorded and the canonical form is valid input for
 * every reader.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            const rows = (await db
                .from("users")
                .whereNotNull("phone")
                .select("id", "tenant_id", "phone", "deleted_at")
                .orderBy("id", "asc")) as Array<{ id: number; tenant_id: number; phone: string; deleted_at: Date | null }>;

            const groups = new Map<string, typeof rows>();
            for (const row of rows) {
                const canonical = localMobile(row.phone);
                if (!canonical) continue;
                const key = `${row.tenant_id}:${canonical}`;
                const list = groups.get(key) ?? [];
                list.push(row);
                groups.set(key, list);
            }

            for (const [key, members] of groups) {
                const canonical = key.slice(key.indexOf(":") + 1);
                if (members.some((row) => row.phone === canonical)) continue;
                const winner = members.find((row) => row.deleted_at === null) ?? members[0];
                await db.from("users").where("id", winner.id).update({ phone: canonical });
            }
        });
    }

    async down() {
        /** Nothing to undo: see the class note. */
    }
}
