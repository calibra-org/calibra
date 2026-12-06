import logger from "@adonisjs/core/services/logger";
import { BaseSchema } from "@adonisjs/lucid/schema";

import { runAccountConversion } from "#database/sql/account_conversion";

/**
 * The account conversion (`docs/multi-workspace.md` §3.10): every staff row gets a global account,
 * the per-shop owner is mapped to `role = 'owner'`, and staff rows lose their credentials. The code
 * lives in `#database/sql/account_conversion` so its spec runs exactly what this runs.
 *
 * Irreversible by design: the stripped credentials are not kept anywhere. Nothing is live, so the way
 * back before go-live is the pre-cutover database snapshot (RUNBOOK); on a spin, re-seed. `down` only
 * unlinks the rows and drops the accounts it can, so the earlier migrations can roll back on an empty
 * database.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            const counts = await runAccountConversion(db);
            logger.info(counts, "account conversion");
        });
    }

    async down() {
        this.defer(async (db) => {
            await db.rawQuery(`UPDATE users SET role = 'admin' WHERE role IN ('owner', 'staff')`);
            await db.rawQuery(`UPDATE users SET account_id = NULL WHERE account_id IS NOT NULL`);
            await db.rawQuery(`UPDATE tenants SET created_by_account_id = NULL WHERE created_by_account_id IS NOT NULL`);
            await db.rawQuery(`DELETE FROM accounts`);
        });
    }
}
