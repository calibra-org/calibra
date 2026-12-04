import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { findReservedSlugTenants } from "#services/platform/reserved_slug_audit";
import { operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * The boot check behind `start/reserved_slug_check.ts`: shops created before their slug became a
 * reserved platform label are listed (migration-free), live shops with ordinary slugs are not.
 */
test.group("Reserved slug audit", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    group.teardown(() => resetPlatformFixtures());

    test("lists a shop whose slug collides with a platform label, and only that one", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const legacy = await provisionShop(client, pat, uid(), { send_invite: false });
        const ordinary = await provisionShop(client, pat, uid(), { send_invite: false });
        const original = String(legacy.slug);
        const tenants = () => db.connection("postgres_admin").from("tenants");
        await tenants().where("id", legacy.id).update({ slug: "grafana" });
        try {
            const found = await findReservedSlugTenants();
            assert.equal(found.find((row) => row.id === Number(legacy.id))?.slug, "grafana");
            assert.notInclude(
                found.map((row) => row.id),
                Number(ordinary.id),
            );
        } finally {
            await tenants().where("id", legacy.id).update({ slug: original });
        }
    });
});
