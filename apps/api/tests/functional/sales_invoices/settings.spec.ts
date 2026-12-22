import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Media from "#models/media";
import { createShopper } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { dataOf, errorOf, resetSalesInvoices } from "#tests/helpers/sales_invoices";

/**
 * The invoice settings «فاکتور» (`docs/invoices.md` §6.6): every member who sells reads them, owners
 * and admins change them; digit fields take Persian digits; the stamp and signature must be images of
 * this shop; a PATCH that changes nothing writes nothing.
 */

const SETTINGS = "/api/v1/admin/settings/sales-invoices";

interface SettingsBody {
    validity_hours: number;
    tax_rate_bp: number;
    tax_enabled: boolean;
    reminder_enabled: boolean;
    pdf_template: "modern" | "official";
    sms_available: boolean;
    seller: {
        name: string | null;
        national_id: string | null;
        postal_code: string | null;
        footer_note: string | null;
        stamp: { id: number; url: string } | null;
        signature: { id: number; url: string } | null;
    };
}

async function image(name: string, tenantId?: number): Promise<number> {
    if (tenantId === undefined) {
        const media = await Media.create({
            kind: "image",
            url: `https://media.test/${name}.webp`,
            mime: "image/webp",
            filename: `${name}.png`,
            sizeBytes: 1000,
        });
        return Number(media.id);
    }
    const now = DateTime.utc().toSQL();
    const [row] = (await db
        .connection("postgres_admin")
        .table("media")
        .insert({
            tenant_id: tenantId,
            kind: "image",
            url: `https://media.test/${name}.webp`,
            mime: "image/webp",
            filename: `${name}.png`,
            size_bytes: 1000,
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number | string }>;
    return Number(row!.id);
}

const auditRows = async () =>
    Number((await db.from("admin_audit_log").where("action", "sales_invoice_settings.update").count("* as n").first()).n);

test.group("Admin sales invoice settings", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await db.rawQuery(`TRUNCATE TABLE "media" RESTART IDENTITY CASCADE`);
        return async () => {
            await dropOtherTenant();
        };
    });

    test("401 without a session; staff read but may not write", async ({ client, assert }) => {
        (await client.get(SETTINGS)).assertStatus(401);
        (await client.patch(SETTINGS).json({})).assertStatus(401);
        const { user } = await createShopper();
        (await client.get(SETTINGS).loginAs(user)).assertStatus(401);

        const staff = await createMember({ role: "staff", email: "staff@invoices.test" });
        const read = await client.get(SETTINGS).loginAs(staff);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        const defaults = dataOf<SettingsBody>(read.body());
        assert.equal(defaults.validity_hours, 48);
        assert.isTrue(defaults.sms_available);
        assert.isNull(defaults.seller.stamp);

        const write = await client.patch(SETTINGS).loginAs(staff).json({ validity_hours: 24 });
        write.assertStatus(403);
        assert.equal(errorOf(write.body()).code, "E_ROLE_REQUIRED");
    });

    test("an owner changes defaults and the seller; Persian digits are stored Latin; a same-value PATCH is a no-op", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const stamp = await image("stamp");
        const body = {
            validity_hours: 72,
            reminder_enabled: false,
            pdf_template: "official",
            seller: {
                name: "فروشگاه نمونه",
                national_id: "۱۰۱۰۱۲۳۴۵۶۷",
                postal_code: "1234567890",
                footer_note: "  ضمانت بازگشت ۷ روزه  ",
                stamp_media_id: stamp,
            },
        };
        const res = await client.patch(SETTINGS).loginAs(owner).json(body);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isTrue(res.body().changed);
        const saved = dataOf<SettingsBody>(res.body());
        assert.equal(saved.validity_hours, 72);
        assert.isFalse(saved.reminder_enabled);
        assert.equal(saved.pdf_template, "official");
        assert.equal(saved.seller.national_id, "10101234567");
        assert.equal(saved.seller.footer_note, "ضمانت بازگشت ۷ روزه");
        assert.deepEqual(saved.seller.stamp, { id: stamp, url: "https://media.test/stamp.webp" });
        assert.equal(await auditRows(), 1);

        const again = await client.patch(SETTINGS).loginAs(owner).json(body);
        again.assertStatus(200);
        assert.isFalse(again.body().changed);
        assert.equal(await auditRows(), 1);

        const cleared = await client
            .patch(SETTINGS)
            .loginAs(owner)
            .json({ seller: { name: "", stamp_media_id: null } });
        assert.isTrue(cleared.body().changed);
        const after = dataOf<SettingsBody>(cleared.body());
        assert.isNull(after.seller.name);
        assert.isNull(after.seller.stamp);
        assert.equal(after.seller.national_id, "10101234567", "a field left out keeps its value");
    });

    test("a code of the wrong shape and another shop's image are refused with the field", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const short = await client
            .patch(SETTINGS)
            .loginAs(owner)
            .json({ seller: { national_id: "12345" } });
        short.assertStatus(422);
        assert.equal(errorOf(short.body()).code, "E_SALES_INVOICE_SETTINGS_INVALID");
        assert.equal(errorOf(short.body()).field, "seller.national_id");

        await ensureOtherTenant();
        const foreign = await image("foreign", OTHER_TENANT_ID);
        const res = await client
            .patch(SETTINGS)
            .loginAs(owner)
            .json({ seller: { signature_media_id: foreign } });
        res.assertStatus(422);
        assert.equal(errorOf(res.body()).code, "E_MEDIA_NOT_FOUND");
        assert.equal(errorOf(res.body()).field, "seller.signature_media_id");
        assert.equal(await auditRows(), 0);
    });
});
