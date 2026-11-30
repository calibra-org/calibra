import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
import Banner from "#models/banner";
import {
    OTHER_TENANT_ID,
    createBannerAdmin,
    createImage,
    createOtherTenantBanner,
    createShopper,
    dropOtherTenant,
    ensureOtherTenant,
} from "#tests/helpers/banners";

interface AdminBannerBody {
    id: number;
    placement: string;
    position: number;
    is_active: boolean;
    status: string;
    link_url: string | null;
    starts_at: string | null;
    ends_at: string | null;
    desktop_media: { id: number; url: string; preview_url: string; width: number | null } | null;
    mobile_media: { id: number } | null;
    translations: Array<{ locale: string; alt: string; title: string | null; cta_label: string | null }>;
}

async function auditCount(action: string): Promise<number> {
    const rows = await AdminAuditLog.query().where("action", action).count("* as total");
    return Number(rows[0]!.$extras.total);
}

test.group("/api/v1/admin/banners", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await cache.clear();
    });
    group.teardown(async () => {
        await dropOtherTenant();
    });

    test("requires authentication", async ({ client }) => {
        (await client.get("/api/v1/admin/banner-placements")).assertStatus(401);
        (await client.get("/api/v1/admin/banners?placement=home_hero")).assertStatus(401);
        (await client.post("/api/v1/admin/banners").json({})).assertStatus(401);
    });

    test("is forbidden for non-admins", async ({ client }) => {
        const shopper = await createShopper();
        const res = await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(shopper);
        res.assertStatus(403);
    });

    test("lists the placement registry with counts", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("hero");
        await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id });
        await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, is_active: false });

        const res = await client.get("/api/v1/admin/banner-placements").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as { data: Array<{ key: string; layout: string; banner_count: number; live_count: number }> };
        const hero = body.data.find((p) => p.key === "home_hero")!;
        assert.equal(hero.layout, "carousel");
        assert.equal(hero.banner_count, 2);
        assert.equal(hero.live_count, 1);
        assert.equal(body.data.find((p) => p.key === "home_promo")!.layout, "grid");
    });

    test("creates a banner with media, link, schedule and copy; audited", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const desktop = await createImage("desk");
        const mobile = await createImage("mob", { width: 1200, height: 600 });
        const res = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({
                placement: "home_hero",
                desktop_media_id: desktop.id,
                mobile_media_id: mobile.id,
                link_url: "/category/phones?sort=newest",
                starts_at: "2026-01-01T00:00:00+03:30",
                ends_at: null,
                translations: [
                    { locale: "fa", alt: "حراج گوشی", title: "حراج گوشی", subtitle: "", cta_label: "خرید" },
                    { locale: "en", alt: "Phone sale" },
                ],
            });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const data = (res.body() as { data: AdminBannerBody }).data;
        assert.equal(data.placement, "home_hero");
        assert.equal(data.position, 0);
        assert.isTrue(data.is_active);
        assert.equal(data.status, "live");
        assert.equal(data.link_url, "/category/phones?sort=newest");
        assert.equal(data.starts_at, "2025-12-31T20:30:00.000Z");
        assert.equal(data.desktop_media!.url, desktop.url);
        assert.include(data.desktop_media!.preview_url, "-1024");
        assert.equal(data.mobile_media!.id, Number(mobile.id));
        const fa = data.translations.find((t) => t.locale === "fa")!;
        assert.equal(fa.cta_label, "خرید");
        assert.equal(data.translations.find((t) => t.locale === "en")!.title, null);
        assert.equal(await auditCount("banners.create"), 1);
    });

    test("appends new banners at the end of their placement", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("a");
        for (let i = 0; i < 3; i++) {
            await client
                .post("/api/v1/admin/banners")
                .withGuard("api")
                .loginAs(admin)
                .json({ placement: "home_promo", desktop_media_id: image.id });
        }
        const res = await client.get("/api/v1/admin/banners?placement=home_promo").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = (res.body() as { data: AdminBannerBody[] }).data;
        assert.deepEqual(
            rows.map((row) => row.position),
            [0, 1, 2],
        );
        const hero = await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(admin);
        assert.lengthOf((hero.body() as { data: unknown[] }).data, 0);
    });

    test("rejects an unknown placement", async ({ client }) => {
        const admin = await createBannerAdmin();
        (await client.get("/api/v1/admin/banners?placement=sidebar").withGuard("api").loginAs(admin)).assertStatus(422);
    });

    test("refuses a placement past its capacity", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("p");
        for (let i = 0; i < 4; i++) {
            const ok = await client
                .post("/api/v1/admin/banners")
                .withGuard("api")
                .loginAs(admin)
                .json({ placement: "home_promo", desktop_media_id: image.id });
            ok.assertStatus(201);
        }
        const res = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_promo", desktop_media_id: image.id });
        res.assertStatus(422);
        assert.equal((res.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.placement_full");
    });

    test("validates links", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("l");
        for (const link of ["//evil.test/x", "javascript:alert(1)", "ftp://files.test/a", "category/phones", "/a b"]) {
            const res = await client
                .post("/api/v1/admin/banners")
                .withGuard("api")
                .loginAs(admin)
                .json({ placement: "home_hero", desktop_media_id: image.id, link_url: link });
            res.assertStatus(422);
            assert.equal((res.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.invalid_link", link);
        }
        const ok = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, link_url: "https://brand.test/landing?a=1" });
        ok.assertStatus(201);
        assert.equal((ok.body() as { data: AdminBannerBody }).data.link_url, "https://brand.test/landing?a=1");
    });

    test("validates the schedule window", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("w");
        const inverted = await client.post("/api/v1/admin/banners").withGuard("api").loginAs(admin).json({
            placement: "home_hero",
            desktop_media_id: image.id,
            starts_at: "2026-12-10T00:00:00Z",
            ends_at: "2026-12-01T00:00:00Z",
        });
        inverted.assertStatus(422);
        assert.equal((inverted.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.invalid_window");

        const garbage = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, starts_at: "next tuesday" });
        garbage.assertStatus(422);
        assert.equal((garbage.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.invalid_timestamp");
    });

    test("refuses media that is not an image or belongs to another shop", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const pdf = await createImage("doc", { width: 0, height: 0 }, "application/pdf");
        const notImage = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: pdf.id });
        notImage.assertStatus(422);
        assert.equal((notImage.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.media_not_image");

        const foreignBanner = await createOtherTenantBanner();
        const foreignMedia = await Banner.query({ connection: "postgres_admin" }).where("id", foreignBanner).firstOrFail();
        const foreign = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: Number(foreignMedia.desktopMediaId) });
        foreign.assertStatus(422);
        assert.equal((foreign.body() as { errors: Array<{ rule: string }> }).errors[0]!.rule, "banner.media_not_found");
    });

    test("PATCH updates fields and copy; a repeated PATCH writes no audit row", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("u");
        const created = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, translations: [{ locale: "fa", alt: "قدیمی" }] });
        const id = (created.body() as { data: AdminBannerBody }).data.id;
        const body = {
            is_active: false,
            link_url: "/deals",
            ends_at: "2030-01-01T00:00:00Z",
            translations: [{ locale: "fa", alt: "جدید", title: "پیشنهاد ویژه" }],
        };
        const res = await client.patch(`/api/v1/admin/banners/${id}`).withGuard("api").loginAs(admin).json(body);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = (res.body() as { data: AdminBannerBody }).data;
        assert.isFalse(data.is_active);
        assert.equal(data.status, "inactive");
        assert.equal(data.link_url, "/deals");
        assert.equal(data.translations[0]!.alt, "جدید");
        assert.equal(await auditCount("banners.update"), 1);

        const again = await client
            .patch(`/api/v1/admin/banners/${id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ ...body, desktop_media_id: image.id });
        again.assertStatus(200);
        assert.equal(await auditCount("banners.update"), 1);

        const cleared = await client
            .patch(`/api/v1/admin/banners/${id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ link_url: null, ends_at: null, translations: [{ locale: "fa", title: "" }] });
        const clearedData = (cleared.body() as { data: AdminBannerBody }).data;
        assert.isNull(clearedData.link_url);
        assert.isNull(clearedData.ends_at);
        assert.isNull(clearedData.translations[0]!.title);
    });

    test("status reflects the schedule", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("s");
        const future = DateTime.utc().plus({ days: 2 }).toISO();
        const past = DateTime.utc().minus({ days: 2 }).toISO();
        const scheduled = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, starts_at: future });
        assert.equal((scheduled.body() as { data: AdminBannerBody }).data.status, "scheduled");
        const expired = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id, ends_at: past });
        assert.equal((expired.body() as { data: AdminBannerBody }).data.status, "expired");
    });

    test("a banner whose artwork was deleted reports missing_image", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("gone");
        const created = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id });
        const id = (created.body() as { data: AdminBannerBody }).data.id;
        await image.delete();
        const res = await client.get(`/api/v1/admin/banners/${id}`).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = (res.body() as { data: AdminBannerBody }).data;
        assert.isNull(data.desktop_media);
        assert.equal(data.status, "missing_image");
    });

    test("reorders by drag and drop; unchanged order writes nothing", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("r");
        const ids: number[] = [];
        for (let i = 0; i < 3; i++) {
            const res = await client
                .post("/api/v1/admin/banners")
                .withGuard("api")
                .loginAs(admin)
                .json({ placement: "home_hero", desktop_media_id: image.id });
            ids.push((res.body() as { data: AdminBannerBody }).data.id);
        }
        const next = [ids[2]!, ids[0]!, ids[1]!];
        const res = await client
            .post("/api/v1/admin/banners/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", ids: next });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(
            (res.body() as { data: AdminBannerBody[] }).data.map((row) => row.id),
            next,
        );
        assert.equal(await auditCount("banners.reorder"), 1);

        await client
            .post("/api/v1/admin/banners/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", ids: next });
        assert.equal(await auditCount("banners.reorder"), 1);

        const partial = await client
            .post("/api/v1/admin/banners/reorder")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", ids: [ids[0]!] });
        partial.assertStatus(422);
    });

    test("deletes a banner; audited", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("d");
        const created = await client
            .post("/api/v1/admin/banners")
            .withGuard("api")
            .loginAs(admin)
            .json({ placement: "home_hero", desktop_media_id: image.id });
        const id = (created.body() as { data: AdminBannerBody }).data.id;
        (await client.delete(`/api/v1/admin/banners/${id}`).withGuard("api").loginAs(admin)).assertStatus(204);
        (await client.get(`/api/v1/admin/banners/${id}`).withGuard("api").loginAs(admin)).assertStatus(404);
        assert.equal(await auditCount("banners.delete"), 1);
    });

    test("another shop's banner is invisible: show / patch / delete 404, reorder 422", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const foreign = await createOtherTenantBanner();
        (await client.get(`/api/v1/admin/banners/${foreign}`).withGuard("api").loginAs(admin)).assertStatus(404);
        (
            await client.patch(`/api/v1/admin/banners/${foreign}`).withGuard("api").loginAs(admin).json({ is_active: false })
        ).assertStatus(404);
        (await client.delete(`/api/v1/admin/banners/${foreign}`).withGuard("api").loginAs(admin)).assertStatus(404);
        (
            await client
                .post("/api/v1/admin/banners/reorder")
                .withGuard("api")
                .loginAs(admin)
                .json({ placement: "home_hero", ids: [foreign] })
        ).assertStatus(422);

        const list = await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(admin);
        assert.lengthOf((list.body() as { data: unknown[] }).data, 0);

        const row = await Banner.query({ connection: "postgres_admin" }).where("id", foreign).firstOrFail();
        assert.equal(Number(row.tenantId), OTHER_TENANT_ID);
        assert.isTrue(row.isActive);
    });
});
