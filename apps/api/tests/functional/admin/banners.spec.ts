import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
import Banner from "#models/banner";
import BannerTranslation from "#models/banner_translation";
import type Media from "#models/media";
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
    desktop_media: { id: number; url: string } | null;
    translations: Array<{ locale: string; alt: string }>;
}

/** A banner written straight to the table (the admin write endpoints are retired). */
async function makeBanner(
    image: Media,
    fields: Partial<{ placement: string; position: number; isActive: boolean; startsAt: DateTime; endsAt: DateTime }> = {},
): Promise<Banner> {
    const banner = await Banner.create({
        placement: fields.placement ?? "home_hero",
        position: fields.position ?? 0,
        isActive: fields.isActive ?? true,
        desktopMediaId: image.id,
        mobileMediaId: null,
        linkUrl: "/deals",
        startsAt: fields.startsAt ?? null,
        endsAt: fields.endsAt ?? null,
    });
    await BannerTranslation.create({
        bannerId: banner.id,
        locale: "fa",
        alt: "بنر",
        title: null,
        subtitle: null,
        ctaLabel: null,
    });
    return banner;
}

async function auditCount(prefix: string): Promise<number> {
    const rows = await AdminAuditLog.query().whereILike("action", `${prefix}%`).count("* as total");
    return Number(rows[0]!.$extras.total);
}

test.group("/api/v1/admin/banners (read only; writes moved to the Composer)", (group) => {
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

    test("is forbidden for non-admins, reads and retired writes alike", async ({ client }) => {
        const shopper = await createShopper();
        (await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(shopper)).assertStatus(403);
        (await client.post("/api/v1/admin/banners").withGuard("api").loginAs(shopper).json({})).assertStatus(403);
    });

    test("lists the placement registry with counts", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("hero");
        await makeBanner(image);
        await makeBanner(image, { position: 1, isActive: false });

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

    test("lists one placement in display order with each banner's status", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("s");
        await makeBanner(image, { position: 0, startsAt: DateTime.utc().plus({ days: 2 }) });
        await makeBanner(image, { position: 1, endsAt: DateTime.utc().minus({ days: 2 }) });
        await makeBanner(image, { position: 2 });

        const res = await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = (res.body() as { data: AdminBannerBody[] }).data;
        assert.deepEqual(
            rows.map((row) => row.status),
            ["scheduled", "expired", "live"],
        );
    });

    test("a banner whose artwork was deleted reports missing_image", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("gone");
        const banner = await makeBanner(image);
        await image.delete();
        const res = await client.get(`/api/v1/admin/banners/${banner.id}`).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = (res.body() as { data: AdminBannerBody }).data;
        assert.isNull(data.desktop_media);
        assert.equal(data.status, "missing_image");
    });

    test("every write answers 410 E_MOVED_TO_COMPOSER and changes nothing", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("w");
        const banner = await makeBanner(image);
        const before = await Banner.query().count("* as total");

        const attempts = [
            client.post("/api/v1/admin/banners").json({ placement: "home_hero", desktop_media_id: image.id }),
            client.patch(`/api/v1/admin/banners/${banner.id}`).json({ is_active: false }),
            client.delete(`/api/v1/admin/banners/${banner.id}`),
            client.post("/api/v1/admin/banners/reorder").json({ placement: "home_hero", ids: [banner.id] }),
        ];
        for (const attempt of attempts) {
            const res = await attempt.withGuard("api").loginAs(admin).header("Accept-Language", "en");
            res.assertStatus(410);
            assert.equal((res.body() as { errors: Array<{ code: string }> }).errors[0]!.code, "E_MOVED_TO_COMPOSER");
        }

        const after = await Banner.query().count("* as total");
        assert.equal(Number(after[0]!.$extras.total), Number(before[0]!.$extras.total));
        const row = await Banner.findOrFail(banner.id);
        assert.isTrue(row.isActive);
        assert.equal(await auditCount("banners."), 0);
    });

    test("another shop's banner is invisible", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const foreign = await createOtherTenantBanner();
        (await client.get(`/api/v1/admin/banners/${foreign}`).withGuard("api").loginAs(admin)).assertStatus(404);
        (await client.delete(`/api/v1/admin/banners/${foreign}`).withGuard("api").loginAs(admin)).assertStatus(410);

        const list = await client.get("/api/v1/admin/banners?placement=home_hero").withGuard("api").loginAs(admin);
        assert.lengthOf((list.body() as { data: unknown[] }).data, 0);

        const row = await Banner.query({ connection: "postgres_admin" }).where("id", foreign).firstOrFail();
        assert.equal(Number(row.tenantId), OTHER_TENANT_ID);
        assert.isTrue(row.isActive);
    });
});
