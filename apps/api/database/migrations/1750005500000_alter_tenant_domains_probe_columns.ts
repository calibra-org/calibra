import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Real domain-probe results on `tenant_domains` (written by `DomainProbeService`): the DNS verdict
 * against the CNAME target, the served certificate's expiry + issuer, the last probe error, and
 * when each check last ran. Subdomain rows are never probed and keep the defaults.
 */
export default class extends BaseSchema {
    protected tableName = "tenant_domains";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.string("dns_status", 12).notNullable().defaultTo("unknown");
            table.timestamp("dns_checked_at", { useTz: true }).nullable();
            table.timestamp("cert_expires_at", { useTz: true }).nullable();
            table.string("cert_issuer", 255).nullable();
            table.text("last_check_error").nullable();
            table.timestamp("last_checked_at", { useTz: true }).nullable();
        });
        this.schema.raw(
            `ALTER TABLE tenant_domains ADD CONSTRAINT tenant_domains_dns_status_check CHECK (dns_status IN ('unknown', 'ok', 'mismatch', 'nxdomain', 'error'))`,
        );
        this.schema.raw(`CREATE INDEX tenant_domains_cert_expires_idx ON tenant_domains (cert_expires_at) WHERE kind = 'custom'`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS tenant_domains_cert_expires_idx`);
        this.schema.raw(`ALTER TABLE tenant_domains DROP CONSTRAINT IF EXISTS tenant_domains_dns_status_check`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumns(
                "dns_status",
                "dns_checked_at",
                "cert_expires_at",
                "cert_issuer",
                "last_check_error",
                "last_checked_at",
            );
        });
    }
}
