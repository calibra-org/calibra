import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * A shop's main custom domain is marked beside its Raayti address, not instead of it: custom domains
 * and payment callbacks keep pointing at the Raayti address. So one primary per kind, not per shop.
 */
export default class extends BaseSchema {
    protected tableName = "tenant_domains";

    async up() {
        this.schema.raw(`DROP INDEX IF EXISTS tenant_domains_one_primary_idx`);
        this.schema.raw(
            `CREATE UNIQUE INDEX tenant_domains_one_primary_idx ON tenant_domains (tenant_id, kind) WHERE is_primary`,
        );
    }

    async down() {
        this.schema.raw(`UPDATE tenant_domains SET is_primary = false WHERE kind = 'custom' AND is_primary`);
        this.schema.raw(`DROP INDEX IF EXISTS tenant_domains_one_primary_idx`);
        this.schema.raw(`CREATE UNIQUE INDEX tenant_domains_one_primary_idx ON tenant_domains (tenant_id) WHERE is_primary`);
    }
}
