import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Every shop is provisioned with one tax class, `standard`, which was named «Standard» in English. Shops
 * are Persian, and the product page also offered «استاندارد» as the label of "no class" (which charges
 * no tax at all), so operators saw two «standard» options with opposite meanings. Provisioning now names
 * the class «استاندارد»; this renames the classes already created, leaving any name an owner changed.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `UPDATE "tax_classes" SET "name" = 'استاندارد', "updated_at" = now() WHERE "slug" = 'standard' AND "name" = 'Standard'`,
        );
    }

    async down() {
        this.schema.raw(
            `UPDATE "tax_classes" SET "name" = 'Standard', "updated_at" = now() WHERE "slug" = 'standard' AND "name" = 'استاندارد'`,
        );
    }
}
