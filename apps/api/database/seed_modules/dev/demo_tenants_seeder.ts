import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import type { MemberRole } from "#authz/roles";
import AttributesSeeder from "#database/seed_modules/dev/attributes_seeder";
import BulkDatasetSeeder, { type BulkSeederOptions } from "#database/seed_modules/dev/bulk_dataset_seeder";
import { DevOnlySeeder } from "#database/seed_modules/dev/dev_only_seeder";
import { AccountService } from "#services/accounts/account_service";
import { DEMO_SHOPS } from "#services/dev_demo_shop/shops";
import { type BrandingSettingsInput, brandingSettingRows } from "#services/storefront_branding_service";
import { runWithTenant } from "#services/tenant_context";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";

/**
 * Each demo tenant is a focused shop whose identity matches what it sells — the name, tagline,
 * about text and palette come from the `dev:demo-shop` presets (`#services/dev_demo_shop/shops`),
 * so a fresh `just spin --purge` reproduces them: **aurora** = lighting (warm amber), **mehr** =
 * beauty & personal care (warm terracotta), **kasra** = fashion (bold violet). A fourth shop,
 * **electro** (electronics), is provisioned by `node ace dev:demo-shop --slug=electro` itself.
 * Logos stay unset (the storefront renders a monogram from the name + accent).
 *
 * The seeded catalog is the generic bulk dataset; the real, focused catalog is a manual opt-in
 * (`dev:demo-shop --slug=<slug> --replace-catalog`). Once a tenant holds imported demo-shop
 * products, re-seeding leaves its dataset alone instead of topping the bulk catalog back up.
 *
 * `volumes` are passed straight to {@link BulkDatasetSeeder}: `products` / `users` (= customers) are
 * explicit, `orders` and `reviews` are explicit so every shop clears the demo targets (≥500 orders,
 * ~200 products) regardless of the customer count. "One big, two small" keeps Aurora the heaviest.
 */
function demoBranding(slug: "aurora" | "mehr" | "kasra"): BrandingSettingsInput {
    const preset = DEMO_SHOPS[slug]!;
    return { name: preset.name.fa, tagline: preset.tagline.fa, palette: preset.palette };
}

const DEMO_TENANTS: ReadonlyArray<{
    slug: string;
    name: string;
    ownerEmail: string;
    volumes: BulkSeederOptions;
    branding: BrandingSettingsInput;
    about: { fa: string; en: string };
}> = [
    {
        slug: "aurora",
        name: "Aurora",
        ownerEmail: "admin@bulk.raayti.dev",
        volumes: { products: 240, users: 400, orders: 650, reviews: 400 },
        branding: demoBranding("aurora"),
        about: DEMO_SHOPS.aurora!.about,
    },
    {
        slug: "mehr",
        name: "Mehr",
        ownerEmail: "admin@mehr.raayti.dev",
        volumes: { products: 200, users: 320, orders: 520, reviews: 320 },
        branding: demoBranding("mehr"),
        about: DEMO_SHOPS.mehr!.about,
    },
    {
        slug: "kasra",
        name: "Kasra",
        ownerEmail: "admin@kasra.raayti.dev",
        volumes: { products: 200, users: 320, orders: 520, reviews: 320 },
        branding: demoBranding("kasra"),
        about: DEMO_SHOPS.kasra!.about,
    },
];

/**
 * Test-env volumes (`NODE_ENV=test`). Small + `images: false` so `db:seed` stays fast under Japa —
 * `seeders.spec` / `seeders_demo.spec` re-run `MainSeeder` in every `each.setup`, and the full
 * sharp image pass at dev volumes would blow the CI shard budget. Per-tenant counts stay distinct so
 * the per-tenant catalog spec can still assert isolation. Keep `seeders_demo.spec`'s expected counts
 * in lockstep with these.
 */
const TEST_VOLUMES: Record<string, BulkSeederOptions> = {
    aurora: { products: 8, users: 6, orders: 6, reviews: 3, images: false },
    mehr: { products: 6, users: 5, orders: 5, reviews: 2, images: false },
    kasra: { products: 5, users: 4, orders: 4, reviews: 2, images: false },
};

/**
 * DEV seed — provisions the three demo tenants (aurora / mehr / kasra) and gives each a
 * **realistic, fully-populated** catalog/customers/orders via {@link BulkDatasetSeeder} — the same
 * generator behind `db:bulk-seed`, run per-tenant at demo volumes. Every tenant gets the nested
 * Digikala-style category tree, brands, tags, ~200+ products (simple/variable with variations,
 * inventory, images, fa+en translations, category/brand/tag links), hundreds of customers with
 * addresses + IR profiles, 500+ orders with consistent totals/statuses/refunds and reviews. Each shop
 * has one owner membership (created by provisioning) plus the shared `team@raayti.dev` membership. Volumes vary per tenant ("one big, two small") to exercise per-tenant isolation
 * and numbering; `kasra` also carries an overdue demo invoice for the dunning UI.
 *
 * Requires the SYSTEM seed first (tenants FK `plans` + `currencies`) — `MainSeeder` orders that.
 *
 * Known dev logins (global accounts, verified, all `Passw0rd1!`): the per-tenant owners
 * `admin@bulk.raayti.dev` (aurora), `admin@mehr.raayti.dev` and `admin@kasra.raayti.dev`, plus
 * `team@raayti.dev` (owner of aurora, admin of mehr, staff of kasra).
 *
 * Idempotent: per-tenant dataset seeding counts existing bulk rows and inserts only the delta, so a
 * re-seed of an existing spin tops it up to target without duplicating. Attributes are seeded
 * per-tenant first so variable products get real variation axes.
 */
/** Every dev login's password (never used outside `development` / `test`). */
const DEV_PASSWORD = "Passw0rd1!";

/** The cross-shop dev account and its role per demo shop. */
export const TEAM_EMAIL = "team@raayti.dev";
/** A verified dev phone, so `team@raayti.dev` can create shops from the switcher (`POST /staff/shops`). */
export const TEAM_PHONE = "09120000700";
/**
 * `electro` (Volta) is built by `dev:demo-shop`, not this seeder: it is joined when it exists, so one
 * sign-in opens every demo shop.
 */
export const TEAM_ROLES: ReadonlyArray<readonly [string, MemberRole]> = [
    ["aurora", "owner"],
    ["mehr", "admin"],
    ["kasra", "staff"],
    ["electro", "owner"],
];

export default class DemoTenantsSeeder extends DevOnlySeeder {
    async run() {
        const provisioning = new TenantProvisioningService();
        const admin = db.connection("postgres_admin");

        const seeded: number[] = [];
        for (const tenant of DEMO_TENANTS) {
            const existing = await admin.from("tenants").where("slug", tenant.slug).first();
            const tenantId = existing
                ? Number(existing.id)
                : (
                      await provisioning.provision({
                          slug: tenant.slug,
                          name: tenant.name,
                          /** Demo shops carry big catalogs: on Starter they read as over-limit (unhealthy). */
                          planKey: "scale",
                          currencyCode: "IRR",
                          ownerEmail: tenant.ownerEmail,
                          ownerPassword: DEV_PASSWORD,
                          ownerResolution: "seed",
                          branding: tenant.branding,
                          /** Demo shops show the full marketplace template; the starter stays one click away. */
                          templateKey: "bazaar",
                      })
                  ).id;
            /** The owner account is upserted (verified contacts) so a spin provisioned before accounts gains one. */
            await this.ensureMembership(tenantId, tenant.ownerEmail, "owner", { keepRole: true });
            /** Branding is upserted unconditionally so spins provisioned before it gain it on re-seed. */
            await this.ensureBranding(admin, tenantId, tenant.name, tenant.branding);
            /**
             * Realistic dataset, unconditional + idempotent: the bulk generator counts existing
             * bulk rows for this tenant and inserts only the delta, so re-seeding an existing spin
             * tops it up to target rather than duplicating.
             */
            await this.ensureAbout(admin, tenantId, tenant.about);
            seeded.push(tenantId);
            if (await this.hasImportedCatalog(admin, tenantId)) continue;
            await this.seedTenantDataset(tenantId, app.inTest ? (TEST_VOLUMES[tenant.slug] ?? tenant.volumes) : tenant.volumes);
            if (tenant.slug === "kasra") await this.ensureOverdueInvoice(tenantId);
        }
        await this.ensureTeamAccount();
        await this.ensureBanners(seeded);
    }

    /**
     * `team@raayti.dev` belongs to every demo shop with a different role (owner of aurora, admin of
     * mehr, staff of kasra), so the shop switcher and the role matrix can be exercised locally. Its
     * verified phone lets it create shops too.
     */
    private async ensureTeamAccount(): Promise<void> {
        const admin = db.connection("postgres_admin");
        for (const [slug, role] of TEAM_ROLES) {
            const tenant = await admin.from("tenants").where("slug", slug).first();
            if (tenant) await this.ensureMembership(Number(tenant.id), TEAM_EMAIL, role, { phone: TEAM_PHONE });
        }
    }

    /**
     * Upserts the dev account behind `email` (verified contacts, an optional phone, password
     * {@link DEV_PASSWORD} when it is created) and its membership of the shop, keyed by `(tenant_id, account_id)`. A removed
     * membership is restored; the role is set unless `keepRole` (a shop's own owner keeps whatever
     * role an operator gave it on this spin).
     */
    private async ensureMembership(
        tenantId: number,
        email: string,
        role: MemberRole,
        opts: { keepRole?: boolean; phone?: string } = {},
    ): Promise<void> {
        const account = await AccountService.upsertForSeed({ email, phone: opts.phone, password: DEV_PASSWORD });
        const admin = db.connection("postgres_admin");
        const now = DateTime.utc().toSQL()!;
        const existing = await admin.from("users").where("tenant_id", tenantId).where("account_id", account.accountId).first();
        if (existing) {
            const patch: Record<string, unknown> = {};
            if (existing.deleted_at !== null) patch.deleted_at = null;
            if (!opts.keepRole && existing.role !== role) patch.role = role;
            if (Object.keys(patch).length > 0) {
                await admin
                    .from("users")
                    .where("id", existing.id)
                    .update({ ...patch, updated_at: now });
            }
            return;
        }
        await admin.table("users").insert({
            tenant_id: tenantId,
            account_id: account.accountId,
            role,
            locale: "fa",
            created_at: now,
            updated_at: now,
        });
    }

    /**
     * Home banner slides generated from each shop's own catalog (`dev:demo-banners`), written into the
     * shop's storefront design, so a fresh spin opens on a curated home. A shop that already has
     * banner slides keeps them. Skipped under Japa: it renders
     * artwork for every shop, which the seeder specs neither need nor should wait for.
     */
    private async ensureBanners(tenantIds: number[]): Promise<void> {
        if (app.inTest) return;
        const { seedDemoBanners } = await import("#services/dev_demo_shop/demo_banners");
        for (const tenantId of tenantIds) {
            try {
                await seedDemoBanners(tenantId);
            } catch (error) {
                logger.warn({ err: error, tenantId }, "demo banners could not be generated");
            }
        }
    }

    /**
     * Fourth demo state for the dunning UI: `kasra` carries an open invoice issued 20 days ago and
     * due 13 days ago (overdue, one day short of "due for suspension"). Idempotent on its key.
     */
    private async ensureOverdueInvoice(tenantId: number): Promise<void> {
        const { InvoiceService } = await import("#services/platform/invoice_service");
        const { BillingStateService } = await import("#services/platform/billing_state_service");
        const { addDays, billingToday } = await import("#services/platform/billing_dates");
        const admin = db.connection("postgres_admin");
        const key = `demo:overdue:${tenantId}`;
        if (await admin.from("invoices").where("idempotency_key", key).first()) return;
        const today = billingToday("Asia/Tehran");
        await admin.transaction(async (trx) => {
            const rows = await trx
                .table("invoices")
                .insert({
                    tenant_id: tenantId,
                    kind: "manual",
                    status: "draft",
                    subtotal: 25_000_000,
                    total: 25_000_000,
                    idempotency_key: key,
                })
                .returning(["id"]);
            const id = Number(rows[0].id);
            await trx.table("invoice_lines").insert({
                invoice_id: id,
                position: 0,
                kind: "custom",
                description: "پشتیبانی ویژه — نمونه",
                quantity: 1,
                unit_amount: 25_000_000,
                line_total: 25_000_000,
            });
            await new InvoiceService().issueInTrx(trx, id, addDays(today, -13));
            await trx
                .from("invoices")
                .where("id", id)
                .update({ issued_at: DateTime.utc().minus({ days: 20 }).toSQL() });
            await BillingStateService.reconcile(trx, tenantId);
        });
    }

    /**
     * Idempotently upsert a demo tenant's branding settings (RULE B). Runs on the admin connection
     * with the GUC set so RLS resolves the tenant; `onConflict` keeps a re-seed a no-op for unchanged
     * rows. Separate from provisioning so an existing tenant (skipped above) still gets branding.
     */
    private async ensureBranding(
        admin: ReturnType<typeof db.connection>,
        tenantId: number,
        name: string,
        branding: BrandingSettingsInput,
    ): Promise<void> {
        const now = DateTime.utc().toSQL()!;
        await admin.transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            for (const row of brandingSettingRows(branding, name)) {
                await trx
                    .table("settings")
                    .insert({
                        tenant_id: tenantId,
                        group_key: "branding",
                        key: row.key,
                        value: JSON.stringify(row.value),
                        type: row.type,
                        created_at: now,
                        updated_at: now,
                    })
                    .onConflict(["tenant_id", "group_key", "key"])
                    .merge(["value", "type", "updated_at"]);
            }
        });
    }

    /** Whether `dev:demo-shop` already gave this tenant its real catalog (`DK-` / `DS-` SKUs). */
    private async hasImportedCatalog(admin: ReturnType<typeof db.connection>, tenantId: number): Promise<boolean> {
        const row = await admin
            .from("products")
            .where("tenant_id", tenantId)
            .where((q) => q.whereILike("sku", "DK-%").orWhereILike("sku", "DS-%"))
            .whereRaw("jsonb_exists(attributes, 'dev_demo_shop')")
            .select("id")
            .first();
        return Boolean(row);
    }

    /** The shop's about text (`general.about_fa|en`), stored for the coming "about" page. */
    private async ensureAbout(
        admin: ReturnType<typeof db.connection>,
        tenantId: number,
        about: { fa: string; en: string },
    ): Promise<void> {
        const now = DateTime.utc().toSQL()!;
        await admin.transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            for (const [key, value] of [
                ["about_fa", about.fa],
                ["about_en", about.en],
            ] as const) {
                await trx
                    .table("settings")
                    .insert({
                        tenant_id: tenantId,
                        group_key: "general",
                        key,
                        value: JSON.stringify(value),
                        type: "string",
                        created_at: now,
                        updated_at: now,
                    })
                    .onConflict(["tenant_id", "group_key", "key"])
                    .merge(["value", "type", "updated_at"]);
            }
        });
    }

    /**
     * Seeds one tenant's full realistic dataset inside its RLS context. Runs on the admin connection
     * (BYPASSRLS) but sets the `app.current_tenant` GUC inside one transaction so the `tenant_id`
     * column default fills every insert, per-tenant numbering counters resolve through `currentTrx()`,
     * and a failure rolls back that tenant's whole dataset.
     *
     * Order matters: {@link AttributesSeeder} first so the per-tenant attribute taxonomy
     * (Color · Size · …) exists for {@link BulkDatasetSeeder} to pin variable-product variations
     * against; then the bulk generator builds the catalog, customers, orders, and reviews.
     */
    private async seedTenantDataset(tenantId: number, volumes: BulkSeederOptions): Promise<void> {
        await db.connection("postgres_admin").transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            await runWithTenant(BigInt(tenantId), trx, async () => {
                await new AttributesSeeder(trx).run();
                await new BulkDatasetSeeder(trx).setOptions(volumes).run();
            });
        });
    }
}
