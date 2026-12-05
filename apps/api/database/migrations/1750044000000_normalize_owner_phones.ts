import logger from "@adonisjs/core/services/logger";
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
 * Shop owners sign in by mobile on the admin (P8.5, `audience: "admin"`), which looks owners up by the
 * normalised phone (`09xxxxxxxxx`). The console stored owner phones exactly as typed until
 * provisioning started normalising them (P8.2), so an owner created in between (`+98912…`,
 * `0098…`, Persian digits) could never sign in by phone. This rewrites every `role = 'admin'` phone
 * to the normalised form.
 *
 * A collision (another user of the same shop already holds the normalised number) is skipped and
 * logged, never merged or overwritten: the owner keeps the old spelling and signs in by email until
 * an operator resolves it. Unparseable numbers (landlines, foreign) are left untouched. `down` is a
 * no-op: the old spellings are not recorded and the normalised form is valid input everywhere.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            const owners = (await db
                .from("users")
                .where("role", "admin")
                .whereNotNull("phone")
                .select("id", "tenant_id", "phone")
                .orderBy("id", "asc")) as Array<{ id: number | string; tenant_id: number | string; phone: string }>;

            for (const owner of owners) {
                const normalised = localMobile(owner.phone);
                if (!normalised || normalised === owner.phone) continue;
                const taken = await db
                    .from("users")
                    .where("tenant_id", owner.tenant_id)
                    .where("phone", normalised)
                    .whereNot("id", owner.id)
                    .first();
                if (taken) {
                    logger.warn(
                        { userId: Number(owner.id), tenantId: Number(owner.tenant_id), heldBy: Number(taken.id) },
                        "owner_phone_normalise_collision",
                    );
                    continue;
                }
                await db.from("users").where("id", owner.id).update({ phone: normalised });
            }
        });
    }

    async down() {
        /** Nothing to undo: see the class note. */
    }
}
