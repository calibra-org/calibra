import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Every shop runs the bazaar template by default (owner's call, 2026-12-04). Provisioning already
 * picks `bazaar` (`DEFAULT_STOREFRONT_TEMPLATE`); this moves the column default with it, so a row
 * inserted any other way gets bazaar too, and moves every shop still on the starter template
 * (`default`) to bazaar. The starter stays selectable in the admin's template picker.
 *
 * A raw update skips the picker's side effects: clear the API cache (`node ace cache:clear`) after
 * running it so cached tenant resolutions and storefront payloads pick up the new template.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE "tenants" ALTER COLUMN "template_key" SET DEFAULT 'bazaar'`);
        this.schema.raw(`UPDATE "tenants" SET "template_key" = 'bazaar', "updated_at" = now() WHERE "template_key" = 'default'`);
    }

    async down() {
        /** Only the column default is restored; which shops were moved is not recorded. */
        this.schema.raw(`ALTER TABLE "tenants" ALTER COLUMN "template_key" SET DEFAULT 'default'`);
    }
}
