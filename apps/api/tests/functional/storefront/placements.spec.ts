import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Banner from "#models/banner";
import BannerTranslation from "#models/banner_translation";
import type Media from "#models/media";
import {
    OTHER_TENANT_SLUG,
    createBannerAdmin,
    createImage,
    createOtherTenantBanner,
    dropOtherTenant,
    ensureOtherTenant,
} from "#tests/helpers/banners";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

interface PlacementBody {
    key: string;
    layout: string;
    desktop_aspect: { width: number; height: number };
    mobile_aspect: { width: number; height: number };
    banners: Array<{
        id: number;
        link_url: string | null;
        alt: string;
        title: string | null;
        cta_label: string | null;
        image: { url: string; width: number | null; height: number | null };
        mobile_image: { url: string } | null;
    }>;
}

const URL = "/api/v1/storefront/placements";

async function makeBanner(
    image: Media,
    fields: Partial<{ placement: string; position: number; isActive: boolean; startsAt: DateTime; endsAt: DateTime }> = {},
    copy: Array<{ locale: string; alt: string; title?: string }> = [],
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
    for (const row of copy) {
        await BannerTranslation.create({
            bannerId: banner.id,
            locale: row.locale,
            alt: row.alt,
            title: row.title ?? null,
            subtitle: null,
            ctaLabel: null,
        });
    }
    return banner;
}

function placement(body: unknown, key: string): PlacementBody {
    return (body as { data: PlacementBody[] }).data.find((p) => p.key === key)!;
}

test.group("/api/v1/storefront/placements", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await cache.clear();
    });
    group.teardown(async () => {
        await cache.clear();
        await dropOtherTenant();
    });

    test("every placement is listed, empty when the shop has no banners", async ({ client, assert }) => {
        const res = await client.get(URL);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const hero = placement(res.body(), "home_hero");
        assert.equal(hero.layout, "carousel");
        assert.deepEqual(hero.desktop_aspect, { width: 1800, height: 500 });
        assert.deepEqual(hero.mobile_aspect, { width: 1200, height: 600 });
        assert.lengthOf(hero.banners, 0);
        assert.equal(placement(res.body(), "home_promo").layout, "grid");
    });

    test("returns live banners in order with ORIGINAL artwork urls and sizes, copy per locale", async ({ client, assert }) => {
        const a = await createImage("a");
        const b = await createImage("b");
        const mobile = await createImage("m", { width: 1200, height: 600 });
        const second = await makeBanner(a, { position: 1 }, [
            { locale: "fa", alt: "دوم" },
            { locale: "en", alt: "Second", title: "Big sale" },
        ]);
        const first = await makeBanner(b, { position: 0 }, [{ locale: "fa", alt: "اول" }]);
        first.mobileMediaId = mobile.id;
        await first.save();

        const res = await client.get(URL).header("Accept-Language", "en");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const hero = placement(res.body(), "home_hero");
        assert.deepEqual(
            hero.banners.map((row) => row.id),
            [Number(first.id), Number(second.id)],
        );
        assert.equal(hero.banners[0]!.image.url, b.url);
        assert.notInclude(hero.banners[0]!.image.url, "-150");
        assert.equal(hero.banners[0]!.image.width, 1800);
        assert.equal(hero.banners[0]!.image.height, 500);
        assert.equal(hero.banners[0]!.mobile_image!.url, mobile.url);
        assert.equal(hero.banners[0]!.alt, "اول", "falls back to fa when en is missing");
        assert.equal(hero.banners[1]!.alt, "Second");
        assert.equal(hero.banners[1]!.title, "Big sale");
        assert.isNull(hero.banners[1]!.mobile_image);
    });

    test("hides inactive, not-yet-started, expired and artwork-less banners", async ({ client, assert }) => {
        const image = await createImage("x");
        const gone = await createImage("gone");
        const live = await makeBanner(image, { position: 0 });
        await makeBanner(image, { position: 1, isActive: false });
        await makeBanner(image, { position: 2, startsAt: DateTime.utc().plus({ hours: 1 }) });
        await makeBanner(image, { position: 3, endsAt: DateTime.utc().minus({ minutes: 1 }) });
        const windowed = await makeBanner(image, {
            position: 4,
            startsAt: DateTime.utc().minus({ hours: 1 }),
            endsAt: DateTime.utc().plus({ hours: 1 }),
        });
        await makeBanner(gone, { position: 5 });
        await gone.delete();

        const res = await client.get(URL);
        res.assertStatus(200);
        assert.deepEqual(
            placement(res.body(), "home_hero").banners.map((row) => row.id),
            [Number(live.id), Number(windowed.id)],
        );
    });

    test("the schedule applies per request even on a warm cache", async ({ client, assert }) => {
        const image = await createImage("t");
        const ending = await makeBanner(image, { endsAt: DateTime.utc().plus({ seconds: 2 }) });
        const warm = await client.get(URL);
        assert.deepEqual(
            placement(warm.body(), "home_hero").banners.map((row) => row.id),
            [Number(ending.id)],
        );
        await new Promise((resolve) => setTimeout(resolve, 2100));
        const later = await client.get(URL);
        later.assertAgainstApiSpec();
        assert.lengthOf(placement(later.body(), "home_hero").banners, 0);
    });

    test("cache: cold miss populates, warm hit skips the query, an admin write invalidates", async ({ client, assert }) => {
        const admin = await createBannerAdmin();
        const image = await createImage("c");
        const banner = await makeBanner(image, {}, [{ locale: "fa", alt: "قدیم" }]);

        const cold = await client.get(URL);
        cold.assertAgainstApiSpec();
        assert.equal(placement(cold.body(), "home_hero").banners[0]!.alt, "قدیم");

        /** Mutate behind the cache's back: the warm entry must still answer. */
        await BannerTranslation.query().where("banner_id", String(banner.id)).update({ alt: "پنهان" });
        const warm = await client.get(URL);
        warm.assertAgainstApiSpec();
        assert.equal(placement(warm.body(), "home_hero").banners[0]!.alt, "قدیم");

        /** An admin write busts the tag. */
        const patch = await client
            .patch(`/api/v1/admin/banners/${banner.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ translations: [{ locale: "fa", alt: "جدید" }] });
        patch.assertStatus(200);
        const fresh = await client.get(URL);
        fresh.assertAgainstApiSpec();
        assert.equal(placement(fresh.body(), "home_hero").banners[0]!.alt, "جدید");
    });

    test("each shop sees only its own banners", async ({ client, assert }) => {
        const image = await createImage("own");
        const own = await makeBanner(image);
        const foreign = await createOtherTenantBanner();

        const mine = await client.get(URL).header("X-Calibra-Tenant", TEST_TENANT_SLUG);
        assert.deepEqual(
            placement(mine.body(), "home_hero").banners.map((row) => row.id),
            [Number(own.id)],
        );
        const theirs = await client.get(URL).header("X-Calibra-Tenant", OTHER_TENANT_SLUG);
        theirs.assertStatus(200);
        theirs.assertAgainstApiSpec();
        assert.deepEqual(
            placement(theirs.body(), "home_hero").banners.map((row) => row.id),
            [foreign],
        );
    });
});
