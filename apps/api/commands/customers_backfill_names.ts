import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

interface Candidate {
    customer_id: number | string;
    first_name: string | null;
    last_name: string | null;
}

/**
 * Give nameless customers the name from their latest order. Shoppers who sign in with an SMS code
 * get a customer row with only a phone, so the admin had nothing to call them by; checkout now
 * fills the name as the order is placed, and this command does the same for orders placed before.
 *
 * For every customer whose first or last name is blank it takes the most recent non-draft order
 * whose billing address carries a name and fills only the blank fields (never overwrites). Safe to
 * run in production and idempotent: a second run finds nothing to do.
 *
 *   node ace customers:backfill-names                     # every shop
 *   node ace customers:backfill-names --tenant=aurora     # one shop (slug or id)
 *   node ace customers:backfill-names --dry-run           # report only, write nothing
 */
export default class CustomersBackfillNames extends BaseCommand {
    static commandName = "customers:backfill-names";
    static description = "Fill blank customer names from each customer's latest order billing name (idempotent)";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Tenant slug or id. Defaults to every tenant." })
    declare tenant?: string;

    @flags.boolean({ description: "Print what would change without writing." })
    declare dryRun?: boolean;

    async run() {
        const tenantId = await this.resolveTenantId();
        if (tenantId === null) return;

        const { currentTrx } = await import("#services/tenant_context");
        const { forEachTenant } = await import("#services/tenant_runner");
        const { backfillCustomerProfile } = await import("#services/customer_profile_backfill");

        let total = 0;
        const ids = await forEachTenant(async (id) => {
            const candidates = (
                await currentTrx().rawQuery(
                    `SELECT DISTINCT ON (o.customer_id) o.customer_id, a.first_name, a.last_name
                       FROM orders o
                       JOIN customers c ON c.id = o.customer_id
                       JOIN order_addresses a ON a.order_id = o.id AND a.kind = 'billing'
                      WHERE c.deleted_at IS NULL
                        AND (btrim(c.first_name) = '' OR btrim(c.last_name) = '')
                        AND o.deleted_at IS NULL
                        AND o.status <> 'draft'
                        AND (btrim(coalesce(a.first_name, '')) <> '' OR btrim(coalesce(a.last_name, '')) <> '')
                      ORDER BY o.customer_id, o.created_at DESC, o.id DESC`,
                )
            ).rows as Candidate[];

            let filled = 0;
            for (const row of candidates) {
                if (this.dryRun) {
                    this.logger.info(
                        `tenant ${id}: customer ${row.customer_id} ← "${`${row.first_name ?? ""} ${row.last_name ?? ""}`.trim()}"`,
                    );
                    filled += 1;
                    continue;
                }
                const result = await backfillCustomerProfile(Number(row.customer_id), {
                    firstName: row.first_name,
                    lastName: row.last_name,
                    email: null,
                });
                if (result.filled.length > 0) filled += 1;
            }
            total += filled;
            this.logger.info(`tenant ${id}: ${this.dryRun ? "would fill" : "filled"} ${filled} customer name(s).`);
        }, tenantId);

        this.logger.success(
            `customers:backfill-names ${this.dryRun ? "would fill" : "filled"} ${total} customer(s) across ${ids.length} tenant(s).`,
        );
    }

    /** `--tenant` as an id (slug resolved on the BYPASSRLS admin connection), `undefined` for all, `null` on a miss. */
    private async resolveTenantId(): Promise<number | undefined | null> {
        if (!this.tenant) return undefined;
        const key = this.tenant.trim();
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const query = db.connection("postgres_admin").from("tenants").whereNull("deleted_at").select("id");
        if (/^\d+$/.test(key)) query.where("id", Number(key));
        else query.where("slug", key);
        const row = (await query.first()) as { id: number | string } | null;
        if (!row) {
            this.logger.error(`Tenant "${this.tenant}" not found.`);
            this.exitCode = 1;
            return null;
        }
        return Number(row.id);
    }
}
