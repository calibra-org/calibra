import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { requireCapability } from "#middleware/member_middleware";
import Customer from "#models/customer";
import CustomerDownload from "#models/customer_download";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { refuseBodyFields, refuseChangeForGrant } from "#services/ai/field_refusals";
import { CacheInvalidation } from "#services/cache_invalidation";
import { aggregateForCustomerIds, fetchCounts, forSingleCustomer } from "#services/customer_stats_service";
import { ACCOUNT_INVITE_TTL_MINUTES, devEchoToken, sendAccountLink, unusablePassword } from "#services/messaging/account_emails";
import { ORDER_LISTED_O_SQL, ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import phoneService from "#services/phone_service";
import { SampleDataService } from "#services/samples/sample_data_service";
import { loadSampleFlags, sampleFlag } from "#services/samples/sample_flags";
import { currentTenantId, withTenantTransaction } from "#services/tenant_context";
import { type AdminCustomersViewQuery, adminCustomersView } from "#table_views/admin/customers";
import CustomerAddressTransformer from "#transformers/customer_address_transformer";
import CustomerDownloadTransformer from "#transformers/customer_download_transformer";
import CustomerTransformer from "#transformers/customer_transformer";
import UserTransformer from "#transformers/user_transformer";
import {
    adminCustomerBatchValidator,
    adminCustomerCreateValidator,
    adminCustomerListValidator,
    adminCustomerUpdateValidator,
} from "#validators/admin/customer_validator";

const ORDER_COUNTED_STATUSES = ["pending", "on_hold", "processing", "completed", "refunded"];
const PAID_ORDER_STATUSES = ["processing", "completed", "refunded"];

export default class AdminCustomersController {
    /**
     * GET /api/v1/admin/customers — list with broad search (name/email/phone/national_id/city/
     * postcode), faceted filters (status, country, tags, channel, marketing opt-ins, range
     * filters), and per-row stats batched via a single GROUP BY query when `include_stats=1`.
     * Soft-deleted rows are excluded unless `tab=trashed`.
     */
    async index(ctx: HttpContext) {
        /** The validator output carries the TableView parsed query plus this endpoint's
         * extension surface (tab / q / role / tags / cities / opt-ins / aggregate filters / …)
         * that can't be modeled as per-field predicates inside the TableView grammar. */
        const payload = (await ctx.request.validateUsing(adminCustomerListValidator)) as AdminCustomersViewQuery & {
            q?: string;
            role?: "customer" | "admin";
            include_stats?: boolean;
            tab?: "any" | "account" | "guest" | "big" | "new" | "inactive" | "no_address" | "trashed";
            cities?: string[];
            regions?: string[];
            tags?: string[];
            email_verified?: boolean;
            opt_in_email?: boolean;
            opt_in_sms?: boolean;
            order_count_min?: number;
            order_count_max?: number;
            lifetime_spend_min?: number;
            lifetime_spend_max?: number;
            aov_min?: number;
            aov_max?: number;
            has_national_id?: boolean;
            with_orders?: boolean;
            no_orders?: boolean;
            last_order_after?: string;
            last_order_before?: string;
        };
        const tab = payload.tab ?? "any";

        const query = Customer.query().preload("user");

        if (tab === "trashed") {
            query.whereNotNull("customers.deleted_at");
        } else {
            query.whereNull("customers.deleted_at");
        }

        if (tab === "account") query.whereNotNull("customers.user_id");
        if (tab === "guest") query.whereNull("customers.user_id");
        if (tab === "new") query.where("customers.created_at", ">=", db.raw(`now() - interval '30 days'`));
        if (tab === "no_address") {
            query.whereNotExists((sub) =>
                sub.from("customer_addresses").whereRaw("customer_addresses.customer_id = customers.id"),
            );
        }
        if (tab === "inactive") {
            query.whereNotExists((sub) =>
                sub
                    .from("orders")
                    .whereRaw("orders.customer_id = customers.id")
                    .whereRaw(ORDER_LISTED_SQL)
                    .whereIn("status", ORDER_COUNTED_STATUSES)
                    .where("orders.created_at", ">=", db.raw(`now() - interval '180 days'`)),
            );
        }
        if (tab === "big") {
            /**
             * "Big spenders" = customers whose paid-status spend reaches the 90th percentile of the
             * customer base. The threshold is computed inline (same query the `/counts` endpoint
             * uses) so the list and the tab count never disagree.
             *
             * `select(db.raw("1"))` is load-bearing: Lucid's `whereExists` callback emits
             * `SELECT *` by default, but combined with `GROUP BY o.customer_id` that violates
             * Postgres's aggregation rules (`column "o.id" must appear in GROUP BY`). EXISTS is
             * indifferent to the projection, so a literal constant is the safest fix.
             */
            query.whereExists((sub) =>
                sub
                    .select(db.raw("1"))
                    .from("orders as o")
                    .whereRaw("o.customer_id = customers.id")
                    .whereRaw(ORDER_LISTED_O_SQL)
                    .whereIn("o.status", PAID_ORDER_STATUSES)
                    .groupBy("o.customer_id")
                    .havingRaw(
                        `COALESCE(SUM(o.grand_total), 0) >= COALESCE((
                            SELECT percentile_cont(0.9) WITHIN GROUP (ORDER BY spend)
                            FROM (
                                SELECT COALESCE(SUM(grand_total), 0) AS spend
                                FROM orders
                                WHERE status IN (${PAID_ORDER_STATUSES.map(() => "?").join(",")})
                                  AND ${ORDER_LISTED_SQL}
                                GROUP BY customer_id
                            ) per_customer
                        ), 0)`,
                        [...PAID_ORDER_STATUSES],
                    ),
            );
        }

        if (payload.q !== undefined) {
            const needle = `%${payload.q.toLowerCase()}%`;
            query.where((q) => {
                q.whereRaw("LOWER(first_name) LIKE ?", [needle])
                    .orWhereRaw("LOWER(last_name) LIKE ?", [needle])
                    .orWhereRaw("LOWER(COALESCE(phone, '')) LIKE ?", [needle])
                    .orWhereHas("user", (uq) => uq.whereRaw("LOWER(email::text) LIKE ?", [needle]))
                    .orWhereExists((sub) =>
                        sub
                            .from("customer_addresses")
                            .whereRaw("customer_addresses.customer_id = customers.id")
                            /** Grouped, so a postcode match stays tied to this customer's own addresses. */
                            .where((match) =>
                                match
                                    .whereRaw("LOWER(city) LIKE ?", [needle])
                                    .orWhereRaw("LOWER(COALESCE(postcode, '')) LIKE ?", [needle]),
                            ),
                    )
                    .orWhereExists((sub) =>
                        sub
                            .from("customer_iran_profiles")
                            .whereRaw("customer_iran_profiles.customer_id = customers.id")
                            .whereRaw("national_id LIKE ?", [needle]),
                    );
            });
        }

        /**
         * SECURITY: the customers list never shows a row linked to a staff membership (the Customer ≠
         * User rule); members are managed on the team page. `role=customer` narrows to account
         * customers (guests left out); no role keeps guests and shoppers.
         */
        query.apply((scopes) => scopes.shoppers());
        if (payload.role) query.whereHas("user", (uq) => uq.where("role", "customer"));
        if (payload.tags && payload.tags.length > 0) {
            query.whereExists((sub) =>
                sub
                    .from("customer_tag_pivot as ctp")
                    .innerJoin("customer_tags as ct", "ct.id", "ctp.tag_id")
                    .whereRaw("ctp.customer_id = customers.id")
                    .whereIn("ct.name", payload.tags ?? []),
            );
        }
        if (payload.cities && payload.cities.length > 0) {
            query.whereExists((sub) =>
                sub
                    .from("customer_addresses")
                    .whereRaw("customer_addresses.customer_id = customers.id")
                    .whereIn(
                        db.raw("LOWER(city)"),
                        payload.cities!.map((c) => c.toLowerCase()),
                    ),
            );
        }
        if (payload.opt_in_email !== undefined) {
            const flag = payload.opt_in_email;
            query.whereExists((sub) =>
                sub
                    .from("customer_marketing_prefs")
                    .whereRaw("customer_marketing_prefs.customer_id = customers.id")
                    .where("email_opt_in", flag),
            );
        }
        if (payload.opt_in_sms !== undefined) {
            const flag = payload.opt_in_sms;
            query.whereExists((sub) =>
                sub
                    .from("customer_marketing_prefs")
                    .whereRaw("customer_marketing_prefs.customer_id = customers.id")
                    .where("sms_opt_in", flag),
            );
        }
        if (payload.has_national_id === true) {
            query.whereExists((sub) =>
                sub
                    .from("customer_iran_profiles")
                    .whereRaw("customer_iran_profiles.customer_id = customers.id")
                    .whereNotNull("national_id"),
            );
        }
        /** `last_order_after` / `last_order_before` are ISO date-time strings emitted by the FE's
         * date-picker → TableView adapter (`dateFilterValueToTableViewFilter`). The picker writes
         * inclusive bounds — after = period start at 00:00, before = period end at 23:59:59.999
         * — so the `>=` / `<=` comparison matches the full trailing day. The calendar layer is
         * the FE's concern; the server sees ISO Gregorian only. */
        const lastOrderAfter = payload.last_order_after;
        const lastOrderBefore = payload.last_order_before;
        const wantOrderFilter =
            payload.with_orders === true ||
            payload.order_count_min !== undefined ||
            payload.order_count_max !== undefined ||
            payload.lifetime_spend_min !== undefined ||
            payload.lifetime_spend_max !== undefined ||
            payload.aov_min !== undefined ||
            payload.aov_max !== undefined ||
            lastOrderAfter !== undefined ||
            lastOrderBefore !== undefined;
        if (wantOrderFilter) {
            query.whereExists((sub) => {
                sub.from("orders")
                    .whereRaw("orders.customer_id = customers.id")
                    .whereRaw(ORDER_LISTED_SQL)
                    .whereIn("status", ORDER_COUNTED_STATUSES);
                if (lastOrderAfter !== undefined) {
                    sub.where("orders.created_at", ">=", lastOrderAfter);
                }
                if (lastOrderBefore !== undefined) {
                    sub.where("orders.created_at", "<=", lastOrderBefore);
                }
            });
        }
        if (payload.no_orders === true) {
            query.whereNotExists((sub) =>
                sub
                    .from("orders")
                    .whereRaw("orders.customer_id = customers.id")
                    .whereRaw(ORDER_LISTED_SQL)
                    .whereIn("status", ORDER_COUNTED_STATUSES),
            );
        }

        const { data: rows, meta } = await adminCustomersView.run<Customer>(query, payload);
        await loadSampleFlags("customer", rows);

        const statsMap =
            payload.include_stats === true && rows.length > 0
                ? await aggregateForCustomerIds(rows.map((r) => Number(r.id)))
                : null;

        return {
            data: rows.map((c) => {
                const transformer = new CustomerTransformer(c);
                const stats = statsMap?.get(Number(c.id));
                return {
                    ...transformer.forAdmin(stats),
                    user: c.user ? new UserTransformer(c.user).forAdmin() : null,
                };
            }),
            meta,
        };
    }

    /** GET /api/v1/admin/customers/counts — tab buckets + footer summary aggregates. */
    async counts(_ctx: HttpContext) {
        const counts = await fetchCounts();
        return { data: counts };
    }

    /** GET /api/v1/admin/customers/:id/stats — lifetime stats + monthly spend series for the detail page. */
    async stats(ctx: HttpContext) {
        const customer = await this.findOrFail(ctx.params.id);
        const stats = await forSingleCustomer(Number(customer.id));
        return {
            data: {
                lifetime_order_count: stats.lifetimeOrderCount,
                lifetime_spend_minor: stats.lifetimeSpendMinor,
                average_order_value_minor: stats.averageOrderValueMinor,
                last_order_at: stats.lastOrderAt,
                first_order_at: stats.firstOrderAt,
                days_since_last_order: stats.daysSinceLastOrder,
                monthly_spend_series: stats.monthlySpendSeries,
                favorite_product_id: stats.favoriteProductId,
            },
        };
    }

    async show(ctx: HttpContext) {
        const customer = await this.findOrFail(ctx.params.id);
        await loadSampleFlags("customer", [customer]);
        await customer.load("tags");
        await customer.load("marketingPref");
        await customer.load("addresses", (query) => query.orderBy("is_default", "desc").orderBy("id", "asc"));
        const stats = await forSingleCustomer(Number(customer.id));
        const transformer = new CustomerTransformer(customer);
        /**
         * `forAdmin(stats)` spreads `lifetime_order_count` / `lifetime_spend_minor` / etc. at the
         * top level — same shape the list endpoint emits — so the admin adapter's `toAdminCustomer`
         * picks them up without a separate detail-only code path. The legacy `stats: { … }`
         * sub-envelope is kept too for any consumer that addresses it nested.
         */
        return {
            data: {
                ...transformer.forAdmin(stats),
                ...transformer.withProfileExtensions(),
                user: customer.user ? new UserTransformer(customer.user).forAdmin() : null,
                tags: customer.tags?.map((t) => t.name) ?? [],
                /** The same tags with their ids, so the record page can detach one without a lookup. */
                tag_items: customer.tags?.map((t) => ({ id: Number(t.id), name: t.name })) ?? [],
                /** Every saved address, the default first: the record page lists them. */
                addresses: customer.addresses.map((address) => new CustomerAddressTransformer(address).toObject()),
                stats: {
                    lifetime_order_count: stats.lifetimeOrderCount,
                    lifetime_spend_minor: stats.lifetimeSpendMinor,
                    average_order_value_minor: stats.averageOrderValueMinor,
                    last_order_at: stats.lastOrderAt,
                    first_order_at: stats.firstOrderAt,
                    days_since_last_order: stats.daysSinceLastOrder,
                },
            },
        };
    }

    /**
     * POST /api/v1/admin/customers — creates a guest customer (no email/password) or a full
     * account customer: an email with a password, or with `send_password_reset_email: true`, which
     * emails the shopper a week-long set-password invite instead. The paths share a transaction so a
     * half-created customer (user without customer or vice versa, or an account without its invite) is
     * never possible.
     */
    async store(ctx: HttpContext) {
        /**
         * Choosing a shopper's password is admin+ (`customers.impersonate`, §4.2); staff send a
         * set-password link. Checked on the raw body first, so the refusal never depends on the rest of
         * the form validating. An AI app creates guest customers only (`docs/mcp.md` §4.9.5).
         */
        refuseBodyFields(ctx, ["password", "send_password_reset_email", "email"]);
        if (ctx.request.input("password")) requireCapability(ctx, "customers.impersonate");
        const payload = await ctx.request.validateUsing(adminCustomerCreateValidator);
        if (payload.password) requireCapability(ctx, "customers.impersonate");

        const sendLink = payload.send_password_reset_email === true;
        const wantsUser = Boolean(payload.email || payload.password || sendLink);
        if (wantsUser && !payload.email) {
            throw new Exception("an account customer needs an email", { status: 422, code: "E_VALIDATION_ERROR" });
        }
        if (wantsUser && !payload.password && !sendLink) {
            throw new Exception("password or send_password_reset_email is required", {
                status: 422,
                code: "E_VALIDATION_ERROR",
            });
        }

        const country = (payload.country_default ?? "IR").toUpperCase();
        const normalizedPhone = payload.phone ? phoneService.normalize(payload.phone, country) : null;

        let inviteToken: string | null = null;
        const customer = await withTenantTransaction(async (trx) => {
            let userId: bigint | number | null = null;
            if (wantsUser && payload.email) {
                const existing = await User.query({ client: trx })
                    .where("email", payload.email)
                    .where("role", "customer")
                    .first();
                if (existing) {
                    throw new Exception("Email already in use", { status: 422, code: "E_VALIDATION_ERROR" });
                }
                const created = await User.create(
                    {
                        email: payload.email,
                        passwordHash: payload.password ?? unusablePassword(),
                        locale: ctx.i18n.locale,
                        role: "customer",
                    },
                    { client: trx },
                );
                userId = created.id;
                if (sendLink) {
                    inviteToken = (await sendAccountLink(created, "invite", ACCOUNT_INVITE_TTL_MINUTES, { trx })).token;
                }
            }

            return await Customer.create(
                {
                    userId,
                    firstName: payload.first_name,
                    lastName: payload.last_name,
                    phone: normalizedPhone,
                    countryDefault: country,
                    isPayingCustomer: false,
                    status: "active",
                    acquisitionChannel: payload.acquisition_channel ?? "admin",
                },
                { client: trx },
            );
        });

        ctx.response.status(201);
        await customer.load("user");
        await recordAudit({
            ctx,
            action: "customer.create",
            entityKind: "customer",
            entityId: Number(customer.id),
            payload: { account: customer.userId !== null, invite: sendLink },
        });
        await CacheInvalidation.customerChanged(currentTenantId(), customer.id);
        return {
            data: {
                ...new CustomerTransformer(customer).toObject(),
                user: customer.user ? new UserTransformer(customer.user).forAdmin() : null,
                /** Non-production echo only; production delivers the invite link by email exclusively. */
                reset_token: devEchoToken(inviteToken),
            },
        };
    }

    async update(ctx: HttpContext) {
        const customer = await this.findOrFail(ctx.params.id);
        /** The phone is identity: changing it hands guest orders to whoever verifies it (§4.9.5). */
        refuseBodyFields(ctx, ["password"]);
        const payload = await ctx.request.validateUsing(adminCustomerUpdateValidator);

        const country = (payload.country_default ?? customer.countryDefault).toUpperCase();
        const normalizedPhone =
            payload.phone === undefined
                ? undefined
                : payload.phone === null
                  ? null
                  : phoneService.normalize(payload.phone, country);
        refuseChangeForGrant(ctx, "phone", normalizedPhone, customer.phone);

        await withTenantTransaction(async (trx) => {
            customer.useTransaction(trx);
            if (payload.first_name !== undefined) customer.firstName = payload.first_name;
            if (payload.last_name !== undefined) customer.lastName = payload.last_name;
            if (payload.country_default !== undefined) customer.countryDefault = country;
            if (normalizedPhone !== undefined) customer.phone = normalizedPhone;
            await customer.save();

            if (customer.user && payload.locale) {
                customer.user.useTransaction(trx);
                customer.user.locale = payload.locale;
                await customer.user.save();
            }
            await SampleDataService.adoptEdited("customer", [customer.id]);
        });

        await recordAudit({
            ctx,
            action: "customer.update",
            entityKind: "customer",
            entityId: Number(customer.id),
            payload: { fields: Object.keys(payload) },
        });
        await CacheInvalidation.customerChanged(currentTenantId(), customer.id);
        await loadSampleFlags("customer", [customer]);
        return {
            data: {
                ...new CustomerTransformer(customer).toObject(),
                is_sample: sampleFlag(customer),
                user: customer.user ? new UserTransformer(customer.user).forAdmin() : null,
            },
        };
    }

    /**
     * Soft-deletes both the customer and the linked user (if any). Phase 05 and later filter the
     * `deleted_at IS NULL` rows at query time, so a soft-deleted customer disappears from listings
     * without losing historical order references.
     */
    async destroy(ctx: HttpContext) {
        const customer = await this.findOrFail(ctx.params.id);
        const now = DateTime.utc();
        await withTenantTransaction(async (trx) => {
            customer.useTransaction(trx);
            customer.deletedAt = now;
            await customer.save();

            if (customer.user) {
                customer.user.useTransaction(trx);
                customer.user.deletedAt = now;
                await customer.user.save();
                await trx.from("auth_access_tokens").where("tokenable_id", Number(customer.user.id)).delete();
            }
        });
        await recordAudit({ ctx, action: "customer.delete", entityKind: "customer", entityId: Number(customer.id) });
        await CacheInvalidation.customerChanged(currentTenantId(), customer.id);
        return ctx.response.noContent();
    }

    async downloads(ctx: HttpContext) {
        const customer = await this.findOrFail(ctx.params.id);
        const rows = await CustomerDownload.query()
            .where("customer_id", Number(customer.id))
            .orderBy("granted_at", "desc")
            .orderBy("id", "desc");
        return { data: rows.map((r) => new CustomerDownloadTransformer(r).toObject()) };
    }

    /**
     * POST /api/v1/admin/customers/batch — atomic create/update/delete/tag-add/tag-remove/
     * status-change grouped under one trx so any failure rolls every change back.
     */
    async batch(ctx: HttpContext) {
        const raw = ctx.request.input("create");
        if (Array.isArray(raw) && raw.some((item) => item && typeof item === "object" && "password" in item && item.password)) {
            requireCapability(ctx, "customers.impersonate");
        }
        const payload = await ctx.request.validateUsing(adminCustomerBatchValidator);
        if ((payload.create ?? []).some((item) => item.password)) requireCapability(ctx, "customers.impersonate");

        const result = await withTenantTransaction(async (trx) => {
            const created: Customer[] = [];
            const updated: Customer[] = [];
            const deletedIds: Array<bigint | number> = [];

            for (const item of payload.create ?? []) {
                const wantsUser = Boolean(item.email || item.password);
                if (wantsUser && (!item.email || !item.password)) {
                    throw new Exception("email and password must be provided together", {
                        status: 422,
                        code: "E_VALIDATION_ERROR",
                    });
                }
                const country = (item.country_default ?? "IR").toUpperCase();
                const normalizedPhone = item.phone ? phoneService.normalize(item.phone, country) : null;
                let userId: bigint | number | null = null;
                if (wantsUser && item.email && item.password) {
                    const existing = await User.query({ client: trx })
                        .where("email", item.email)
                        .where("role", "customer")
                        .first();
                    if (existing) {
                        throw new Exception(`email ${item.email} already in use`, {
                            status: 422,
                            code: "E_VALIDATION_ERROR",
                        });
                    }
                    const user = await User.create(
                        {
                            email: item.email,
                            passwordHash: item.password,
                            locale: ctx.i18n.locale,
                            role: "customer",
                        },
                        { client: trx },
                    );
                    userId = user.id;
                }
                const customer = await Customer.create(
                    {
                        userId,
                        firstName: item.first_name,
                        lastName: item.last_name,
                        phone: normalizedPhone,
                        countryDefault: country,
                        isPayingCustomer: false,
                        status: "active",
                        acquisitionChannel: item.acquisition_channel ?? "admin",
                    },
                    { client: trx },
                );
                created.push(customer);
            }

            for (const patch of payload.update ?? []) {
                const customer = await Customer.query({ client: trx })
                    .where("id", patch.id)
                    .apply((scopes) => scopes.shoppers())
                    .first();
                if (!customer) {
                    throw new Exception(`Customer ${patch.id} not found`, {
                        status: 404,
                        code: "E_NOT_FOUND",
                    });
                }
                const country = (patch.country_default ?? customer.countryDefault).toUpperCase();
                if (patch.first_name !== undefined) customer.firstName = patch.first_name;
                if (patch.last_name !== undefined) customer.lastName = patch.last_name;
                if (patch.country_default !== undefined) customer.countryDefault = country;
                if (patch.phone !== undefined) {
                    customer.phone = patch.phone === null ? null : phoneService.normalize(patch.phone, country);
                }
                await customer.save();
                updated.push(customer);
            }

            await SampleDataService.adoptEdited(
                "customer",
                updated.map((customer) => customer.id),
            );

            const now = DateTime.utc();
            for (const id of payload.delete ?? []) {
                const customer = await Customer.query({ client: trx })
                    .where("id", id)
                    .apply((scopes) => scopes.shoppers())
                    .preload("user")
                    .first();
                if (!customer) {
                    throw new Exception(`Customer ${id} not found`, { status: 404, code: "E_NOT_FOUND" });
                }
                customer.deletedAt = now;
                await customer.save();
                if (customer.user) {
                    customer.user.deletedAt = now;
                    await customer.user.save();
                    await trx.from("auth_access_tokens").where("tokenable_id", Number(customer.user.id)).delete();
                }
                deletedIds.push(id);
            }

            return { created, updated, deletedIds };
        });

        const touched = [...result.created.map((c) => c.id), ...result.updated.map((c) => c.id), ...result.deletedIds];
        for (const id of touched) {
            await CacheInvalidation.customerChanged(currentTenantId(), id);
        }

        return {
            data: {
                created: result.created.map((c) => new CustomerTransformer(c).toObject()),
                updated: result.updated.map((c) => new CustomerTransformer(c).toObject()),
                deleted: result.deletedIds,
            },
        };
    }

    /**
     * Restore a soft-deleted customer. Mirrors the cascade: the linked user (if any) also clears
     * its `deleted_at`. Auth tokens are NOT restored — the user must sign in fresh.
     */
    async restore(ctx: HttpContext) {
        const numericId = Number(ctx.params.id);
        if (!Number.isFinite(numericId)) {
            throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        }
        const customer = await Customer.query()
            .where("id", numericId)
            .whereNotNull("customers.deleted_at")
            .apply((scopes) => scopes.shoppers())
            .preload("user")
            .first();
        if (!customer) {
            throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        }
        await withTenantTransaction(async (trx) => {
            customer.useTransaction(trx);
            customer.deletedAt = null;
            await customer.save();
            if (customer.user) {
                customer.user.useTransaction(trx);
                customer.user.deletedAt = null;
                await customer.user.save();
            }
        });
        await recordAudit({ ctx, action: "customer.restore", entityKind: "customer", entityId: Number(customer.id) });
        await CacheInvalidation.customerChanged(currentTenantId(), customer.id);
        return {
            data: {
                ...new CustomerTransformer(customer).toObject(),
                user: customer.user ? new UserTransformer(customer.user).forAdmin() : null,
            },
        };
    }

    private async findOrFail(id: unknown): Promise<Customer> {
        const numericId = Number(id);
        if (!Number.isFinite(numericId)) {
            throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        }
        const customer = await Customer.query()
            .where("id", numericId)
            .whereNull("customers.deleted_at")
            .apply((scopes) => scopes.shoppers())
            .preload("user")
            .preload("iranProfile")
            .first();
        if (!customer) {
            throw new Exception("Customer not found", { status: 404, code: "E_NOT_FOUND" });
        }
        return customer;
    }
}
