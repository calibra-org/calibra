import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import Media from "#models/media";
import type User from "#models/user";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { makeUser } from "#tests/helpers/members";

/** Shared fixtures for the banner specs (admin CRUD, storefront read, isolation). */

export async function createBannerAdmin(): Promise<User> {
    const user = await makeUser({ email: "admin@raayti.dev", passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR", status: "active" });
    return user;
}

export async function createShopper(): Promise<User> {
    return makeUser({ email: "shopper@raayti.dev", passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
}

/** A library image in the test tenant, with a 150px `thumbnail` variant the storefront must never get. */
export async function createImage(name: string, size = { width: 1800, height: 500 }, mime = "image/webp"): Promise<Media> {
    return Media.create({
        kind: mime.startsWith("image/") ? "image" : "file",
        url: `https://media.test/tenants/100000/media/${name}.webp`,
        mime,
        filename: `${name}.webp`,
        width: size.width,
        height: size.height,
        sizeBytes: 1000,
        attributes: {
            variants: {
                thumbnail: { url: `https://media.test/tenants/100000/media/${name}-150.webp`, width: 150, height: 42 },
                large: { url: `https://media.test/tenants/100000/media/${name}-1024.webp`, width: 1024, height: 284 },
            },
        },
    });
}

/** A second active tenant (reserved id) for isolation checks, created on the BYPASSRLS connection. */
export const OTHER_TENANT_ID = 100_091;
export const OTHER_TENANT_SLUG = "banners-other";

export async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Other Shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "bazaar",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .merge(["slug", "name", "template_key", "status"]);
    await invalidateTenantResolution();
}

/** A live banner owned by the other tenant (media + banner + fa copy), written past RLS. */
export async function createOtherTenantBanner(placement = "home_hero"): Promise<number> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const [media] = (await admin
        .table("media")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            kind: "image",
            url: "https://media.test/tenants/100091/media/other.webp",
            mime: "image/webp",
            filename: "other.webp",
            width: 1800,
            height: 500,
            size_bytes: 1000,
            attributes: JSON.stringify({}),
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    const [banner] = (await admin
        .table("banners")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            placement,
            position: 0,
            is_active: true,
            desktop_media_id: Number(media!.id),
            created_at: now,
            updated_at: now,
        })
        .returning("id")) as Array<{ id: number }>;
    await admin.table("banner_translations").insert({
        tenant_id: OTHER_TENANT_ID,
        banner_id: Number(banner!.id),
        locale: "fa",
        alt: "بنر فروشگاه دیگر",
        created_at: now,
        updated_at: now,
    });
    return Number(banner!.id);
}

export async function dropOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    await admin.from("banners").where("tenant_id", OTHER_TENANT_ID).delete();
    await admin.from("media").where("tenant_id", OTHER_TENANT_ID).delete();
    await admin.from("tenants").where("id", OTHER_TENANT_ID).delete();
    await invalidateTenantResolution();
}
