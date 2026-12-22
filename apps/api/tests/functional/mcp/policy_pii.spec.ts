import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { MCP_ROUTE_POLICY, type McpRoutePolicy } from "#authz/mcp_policy";
import { OrderStatus } from "#enums/order_status";
import { CouponFactory } from "#factories/coupon_factory";
import CouponRedemption from "#models/coupon_redemption";
import Customer from "#models/customer";
import CustomerNote from "#models/customer_note";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import PaymentAttempt from "#models/payment_attempt";
import PaymentGateway from "#models/payment_gateway";
import ProductReview from "#models/product_review";
import ReturnRequest from "#models/return_request";
import type User from "#models/user";
import { budgetDay } from "#services/ai/policy_defaults";
import { createProduct } from "#tests/functional/catalog/helpers";
import { createShopper } from "#tests/helpers/account";
import { createGrant, grantRequest, requestLog, resetMcp, type TestGrant } from "#tests/helpers/mcp";
import { createMember } from "#tests/helpers/members";
import { nextTestNumber, resetPhase05 } from "#tests/helpers/orders";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

type Method = "get" | "post" | "put" | "patch" | "delete";

/** One request a case sends as a grant. */
interface Call {
    method: Method;
    url: string;
    body?: Record<string, unknown>;
    qs?: Record<string, unknown>;
}

interface Fixture {
    owner: User;
    grant: TestGrant;
}

/** Builds fresh rows and answers the request to send; run once per request, so writes never repeat. */
type CaseSetup = (fixture: Fixture) => Promise<Call>;

const BASE = "/api/v1/admin";
const TODAY = () => DateTime.now().setZone("Asia/Tehran").toISODate()!;

let returnNumber = 7000;
let seq = 0;

/** A unique suffix for codes and phones. */
function next(): string {
    seq += 1;
    return String(1000 + seq);
}

/** A guest customer with a phone on file. */
async function customer(phone = "09121112233"): Promise<Customer> {
    return Customer.create({
        tenantId: TEST_TENANT_ID,
        firstName: "سارا",
        lastName: "کریمی",
        phone,
        countryDefault: "IR",
        status: "active",
    } as never);
}

/** A paid (processing) order of `buyer` with billing and shipping addresses that carry contact details. */
async function order(buyer?: Customer): Promise<Order> {
    const row = await Order.create({
        tenantId: TEST_TENANT_ID,
        orderNumber: await nextTestNumber("order"),
        status: OrderStatus.Processing,
        customerId: buyer ? buyer.id : null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "checkout",
        billingEmail: "buyer@example.com",
        datePaidAt: DateTime.utc(),
        itemsTotal: 1000,
        grandTotal: 1000,
    });
    for (const kind of ["billing", "shipping"] as const) {
        await OrderAddress.create({
            tenantId: TEST_TENANT_ID,
            orderId: row.id,
            kind,
            firstName: "خریدار",
            lastName: "آزمایشی",
            addressLine1: "خیابان یک",
            city: "تهران",
            country: "IR",
            phone: "09120000000",
            email: kind === "billing" ? "buyer@example.com" : null,
            attributes: {},
        });
    }
    return row;
}

async function returnRequest(status: "requested" | "approved"): Promise<ReturnRequest> {
    const buyer = await customer();
    const placed = await order(buyer);
    returnNumber += 1;
    return ReturnRequest.create({
        returnNumber,
        orderId: placed.id,
        customerId: buyer.id,
        status,
        reason: "damaged",
        photos: [],
    } as never);
}

async function review(withReply = false): Promise<ProductReview> {
    const product = await createProduct({ fa: { name: "گوشی آزمایشی" }, en: { name: "Spec phone" } });
    return ProductReview.create({
        productId: product.id,
        customerId: null,
        reviewerName: "رضا",
        reviewerEmail: "reza@example.com",
        body: "باتری خوبی دارد.",
        rating: 4,
        status: "pending",
        verified: false,
        ...(withReply ? { replyBody: "ممنون از شما", repliedAt: DateTime.utc(), replyDraft: false } : {}),
    } as never);
}

async function noted(author: User): Promise<Customer> {
    const row = await customer();
    await CustomerNote.create({ customerId: Number(row.id), authorUserId: Number(author.id), body: "مشتری وفادار" } as never);
    return row;
}

async function redeemedCoupon(): Promise<number> {
    const coupon = await CouponFactory.merge({ code: `SPEC${next()}` }).create();
    const buyer = await customer();
    const placed = await order(buyer);
    await CouponRedemption.create({
        couponId: coupon.id,
        orderId: placed.id,
        customerId: buyer.id,
        emailSnapshot: "buyer@example.com",
    } as never);
    return Number(coupon.id);
}

async function paymentAttempt(): Promise<void> {
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const placed = await order();
    const attempt = new PaymentAttempt();
    attempt.orderId = placed.id;
    attempt.gatewayId = gateway.id;
    attempt.gatewayCodeSnapshot = gateway.code;
    attempt.amountMinor = 1000;
    attempt.currency = "IRR";
    attempt.status = "verified" as never;
    attempt.gatewayPayload = { card_pan_masked: "603799******1234" };
    attempt.initiatedAt = DateTime.utc();
    await attempt.save();
}

/** A sales-invoice draft of `buyer`, with version 1's snapshot and a cancel event that names a person. */
async function salesInvoice(buyer: Customer): Promise<number> {
    const person = { kind: "person", first_name: "سارا", last_name: "کریمی", phone: "+989121112233" };
    const [row] = await admin()
        .table("sales_invoices")
        .insert({
            tenant_id: TEST_TENANT_ID,
            kind: "proforma",
            status: "draft",
            proforma_number: await nextTestNumber("proforma"),
            client_ref: randomUUID(),
            customer_id: buyer.id,
            buyer: JSON.stringify(person),
            currency_display: "IRT",
            validity_hours: 48,
            tax_enabled: false,
            prices_include_tax: false,
            reminder_enabled: false,
        })
        .returning("id");
    const id = Number(row.id);
    const event = { tenant_id: TEST_TENANT_ID, invoice_id: id, version: 1, actor_kind: "system" };
    const content = {
        kind: "proforma",
        buyer: person,
        address: null,
        lines: [],
        totals: { grand_total: 0 },
        customer_id: Number(buyer.id),
    };
    await admin()
        .table("sales_invoice_events")
        .multiInsert([
            { ...event, type: "sent", payload: JSON.stringify({ snapshot: content, recipient: "0912***2233" }) },
            { ...event, type: "cancelled", payload: JSON.stringify({ reason: "به درخواست خانم کریمی" }) },
        ]);
    return id;
}

/** What a draft write sends: an address and a buyer with a phone, which its answer must not repeat. */
const SALES_INVOICE_BODY = {
    buyer: { first_name: "سارا", phone: "09121112233" },
    address: { recipient_name: "سارا کریمی", address_line_1: "خیابان یک" },
    lines: [{ kind: "custom", name: "نصب", quantity_milli: 1000, unit_price: 1_000_000 }],
};

/**
 * Every `mask` route of the policy, keyed by route name. A new mask route needs a case here (the first
 * test fails otherwise), so its field paths are proved to exist in the answer and to be stripped.
 */
const MASK_CASES: Record<string, CaseSetup> = {
    "admin.orders.index": async () => {
        await order(await customer());
        return { method: "get", url: `${BASE}/orders` };
    },
    "admin.reports.orders": async () => {
        await order();
        return { method: "get", url: `${BASE}/reports/orders`, qs: { date_from: TODAY(), date_to: TODAY() } };
    },
    "admin.reviews.index": async () => {
        await review();
        return { method: "get", url: `${BASE}/reviews` };
    },
    "admin.reviews.update": async () => ({
        method: "patch",
        url: `${BASE}/reviews/${(await review()).id}`,
        body: { status: "approved" },
    }),
    "admin.reviews.reply.store": async () => ({
        method: "post",
        url: `${BASE}/reviews/${(await review()).id}/reply`,
        body: { body: "ممنون از نظر شما" },
    }),
    "admin.reviews.reply.update": async () => ({
        method: "patch",
        url: `${BASE}/reviews/${(await review(true)).id}/reply`,
        body: { body: "ممنون از نظر دقیق شما" },
    }),
    "admin.reviews.reply.destroy": async () => ({ method: "delete", url: `${BASE}/reviews/${(await review(true)).id}/reply` }),
    "admin.payment_attempts.index": async () => {
        await paymentAttempt();
        return { method: "get", url: `${BASE}/payment-attempts` };
    },
    "admin.orders.status": async () => ({
        method: "post",
        url: `${BASE}/orders/${(await order(await customer())).id}/status`,
        body: { to_status: "completed" },
    }),
    "admin.orders.markShipped": async () => ({
        method: "post",
        url: `${BASE}/orders/${(await order(await customer())).id}/mark-shipped`,
        body: { notify_customer: false },
    }),
    "admin.orders.address.update": async () => ({
        method: "patch",
        url: `${BASE}/orders/${(await order(await customer())).id}/addresses/billing`,
        body: { first_name: "خریدار", last_name: "تازه", address_line_1: "خیابان یک", city: "تهران", country: "IR" },
    }),
    "admin.returns.index": async () => {
        await returnRequest("requested");
        return { method: "get", url: `${BASE}/returns` };
    },
    "admin.returns.show": async () => ({ method: "get", url: `${BASE}/returns/${(await returnRequest("requested")).id}` }),
    "admin.returns.approve": async () => ({
        method: "post",
        url: `${BASE}/returns/${(await returnRequest("requested")).id}/approve`,
        body: {},
    }),
    "admin.returns.reject": async () => ({
        method: "post",
        url: `${BASE}/returns/${(await returnRequest("requested")).id}/reject`,
        body: { note: "کالا آسیبی ندیده است" },
    }),
    "admin.returns.receive": async () => ({
        method: "post",
        url: `${BASE}/returns/${(await returnRequest("approved")).id}/receive`,
        body: {},
    }),
    "admin.customers.timeline": async ({ owner }) => ({
        method: "get",
        url: `${BASE}/customers/${(await noted(owner)).id}/timeline`,
    }),
    "admin.customers.notes.index": async ({ owner }) => ({
        method: "get",
        url: `${BASE}/customers/${(await noted(owner)).id}/notes`,
    }),
    "admin.customers.notes.store": async () => ({
        method: "post",
        url: `${BASE}/customers/${(await customer()).id}/notes`,
        body: { body: "پیگیری سفارش بعدی" },
    }),
    "admin.customers.store": async () => ({
        method: "post",
        url: `${BASE}/customers`,
        body: { first_name: "مریم", last_name: "احمدی", phone: `0912555${next()}` },
    }),
    "admin.customers.update": async () => ({
        method: "put",
        url: `${BASE}/customers/${(await createShopper({ email: `shopper${next()}@example.com` })).customer.id}`,
        body: { first_name: "سارا‌سادات" },
    }),
    "admin.coupons.redemptions": async () => ({ method: "get", url: `${BASE}/coupons/${await redeemedCoupon()}/redemptions` }),
    "admin.coupons.store": async () => ({
        method: "post",
        url: `${BASE}/coupons`,
        body: { code: `AI${next()}`, discount_type: "percent", amount_percent: 10 },
    }),
    "admin.coupons.patch": async () => ({
        method: "patch",
        url: `${BASE}/coupons/${(await CouponFactory.merge({ code: `PATCH${next()}` }).create()).id}`,
        body: { usage_limit_global: 5 },
    }),
    "admin.sales_invoices.events": async () => ({
        method: "get",
        url: `${BASE}/sales-invoices/${await salesInvoice(await customer())}/events`,
    }),
    "admin.sales_invoices.store": async () => ({
        method: "post",
        url: `${BASE}/sales-invoices`,
        body: { ...SALES_INVOICE_BODY, client_ref: randomUUID(), kind: "proforma" },
    }),
    "admin.sales_invoices.update": async () => ({
        method: "put",
        url: `${BASE}/sales-invoices/${await salesInvoice(await customer())}`,
        body: SALES_INVOICE_BODY,
    }),
};

/** Every `count` route, keyed by route name: the request and the ids it serves. */
const COUNT_CASES: Record<string, (fixture: Fixture) => Promise<{ call: Call; ids: number[] }>> = {
    "admin.customers.index": async () => {
        const rows = [await customer("09121110001"), await customer("09121110002")];
        return { call: { method: "get", url: `${BASE}/customers` }, ids: rows.map((row) => Number(row.id)) };
    },
    "admin.customers.show": async () => {
        const row = await customer();
        return { call: { method: "get", url: `${BASE}/customers/${row.id}` }, ids: [Number(row.id)] };
    },
    "admin.orders.show": async () => {
        const row = await order(await customer());
        return { call: { method: "get", url: `${BASE}/orders/${row.id}` }, ids: [Number(row.id)] };
    },
    "admin.sales_invoices.index": async () => {
        const buyer = await customer();
        await salesInvoice(buyer);
        return { call: { method: "get", url: `${BASE}/sales-invoices` }, ids: [Number(buyer.id)] };
    },
    "admin.sales_invoices.show": async () => {
        const buyer = await customer();
        return { call: { method: "get", url: `${BASE}/sales-invoices/${await salesInvoice(buyer)}` }, ids: [Number(buyer.id)] };
    },
    "admin.sales_invoices.versions.show": async () => {
        const buyer = await customer();
        const url = `${BASE}/sales-invoices/${await salesInvoice(buyer)}/versions/1`;
        return { call: { method: "get", url }, ids: [Number(buyer.id)] };
    },
};

function send(client: ApiClient, grant: TestGrant, call: Call) {
    const request = grantRequest(client, call.method, call.url, grant);
    if (call.qs) request.qs(call.qs);
    return call.body === undefined ? request : request.json(call.body);
}

/** The rows a mask applies to: `data` as a list or one object, plus `data.items` / `data.rows`. */
function rowsOf(body: unknown): Array<Record<string, unknown>> {
    const data = (body as { data?: unknown } | null)?.data;
    if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
    if (data === null || typeof data !== "object") return [];
    const record = data as Record<string, unknown>;
    const nested = [record.items, record.rows].filter(Array.isArray).flat() as Array<Record<string, unknown>>;
    return [record, ...nested];
}

/** Whether `row` holds the dotted `path` as a key (its value may be `null`). */
function hasPath(row: Record<string, unknown>, path: string): boolean {
    let target: unknown = row;
    for (const part of path.split(".")) {
        if (target === null || typeof target !== "object" || !Object.hasOwn(target, part)) return false;
        target = (target as Record<string, unknown>)[part];
    }
    return true;
}

/** Runs `fn` with `route`'s policy replaced, restoring the real entry afterwards. */
async function withPolicy<T>(route: string, policy: McpRoutePolicy, fn: () => Promise<T>): Promise<T> {
    const table = MCP_ROUTE_POLICY as Record<string, McpRoutePolicy>;
    const real = table[route]!;
    table[route] = policy;
    try {
        return await fn();
    } finally {
        table[route] = real;
    }
}

/** The policy without its plan gate, so a `tier: 2` route's own answer can be checked directly. */
function withoutTier(policy: McpRoutePolicy): McpRoutePolicy {
    const { tier: _tier, ...rest } = policy;
    return rest;
}

async function rowsUsed(userId: number): Promise<number> {
    const row = await admin()
        .from("ai_budget_usage")
        .where({ tenant_id: TEST_TENANT_ID, user_id: userId, day: budgetDay(), metric: "customer_rows_per_day", entity_key: "" })
        .first();
    return Number(row?.amount ?? 0);
}

/**
 * The PII declarations of every route in `MCP_ROUTE_POLICY` (`docs/mcp.md` §5.11), on real answers:
 * each `count` route raises `customer_rows_per_day` and logs the ids it served, each `mask` route's
 * field paths exist in the answer and never reach a grant, and the audit rows of grant writes carry
 * `via = mcp`.
 */
test.group("mcp / policy pii", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        /** Reseeds the foundation (the `cod` gateway the payment-attempt case needs) when another spec truncated it. */
        await resetPhase05();
        await admin().from("product_reviews").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("products").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("coupons").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("sales_invoices").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customer_notes").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customer_status_history").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("customers").where("tenant_id", TEST_TENANT_ID).delete();
    });

    test("every count and mask route of the policy has a case here", ({ assert }) => {
        const byMode = (mode: string) =>
            Object.entries(MCP_ROUTE_POLICY)
                .filter(([, policy]) => policy.pii.mode === mode)
                .map(([name]) => name);
        assert.sameMembers(byMode("count"), Object.keys(COUNT_CASES), "add the route to COUNT_CASES");
        assert.sameMembers(byMode("mask"), Object.keys(MASK_CASES), "add the route to MASK_CASES");
        assert.sameMembers(byMode("export"), ["admin.mcp.plans.export_next"], "export pages are covered by plans.spec.ts");
    });

    test("an order write answers no postal address: the customer is reduced to id and name", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@pii.test", role: "owner" });
        const grant = await createGrant(owner);
        for (const route of ["admin.orders.status", "admin.orders.markShipped", "admin.orders.address.update"]) {
            const res = await send(client, grant, await MASK_CASES[route]!({ owner, grant }));
            assert.isBelow(res.status(), 300, `${route}: ${JSON.stringify(res.body()).slice(0, 300)}`);
            const text = JSON.stringify(res.body());
            for (const leak of ["خیابان یک", "address_line_1", "postcode", "billing_address", "shipping_address"]) {
                assert.notInclude(text, leak, `${route} answers "${leak}"`);
            }
            const data = (res.body() as { data: { customer: Record<string, unknown> } }).data;
            assert.sameMembers(Object.keys(data.customer), ["id", "first_name", "last_name", "has_account"], route);
        }
        assert.equal(await rowsUsed(grant.userId), 0, "a masked answer spends no customer rows");
    });

    test("each count route raises customer_rows_per_day by the rows it served and logs their ids", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@pii.test", role: "owner" });
        const grant = await createGrant(owner);
        let expected = 0;
        for (const [route, build] of Object.entries(COUNT_CASES)) {
            const { call, ids } = await build({ owner, grant });
            const res = await send(client, grant, call);
            assert.equal(res.status(), 200, `${route}: ${JSON.stringify(res.body()).slice(0, 300)}`);
            expected += ids.length;
            assert.equal(await rowsUsed(grant.userId), expected, route);
            const row = (await requestLog(grant.id)).find((entry) => entry.route_name === route)!;
            assert.equal(row.pii_rows, ids.length, route);
            assert.includeMembers((row.pii_entity_ids as string[]).map(Number), ids, route);
        }
    }).timeout(60_000);

    test("each mask route answers its masked fields to nobody but the dashboard", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@pii.test", role: "owner" });
        const grantIds: number[] = [];
        for (const [route, setup] of Object.entries(MASK_CASES)) {
            /** One grant per route: together the write cases exceed `mcp_grant_writes` (30 a minute). */
            const grant = await createGrant(owner);
            grantIds.push(grant.id);
            const real = MCP_ROUTE_POLICY[route]!;
            if (real.pii.mode !== "mask") throw new Error(`${route} is not a mask route`);
            const fields = real.pii.fields;
            const open = withoutTier({ ...real, pii: { mode: "none", reason: "spec: the unmasked answer" } });
            const unmasked = await withPolicy(route, open, async () => send(client, grant, await setup({ owner, grant })));
            assert.isBelow(unmasked.status(), 300, `${route}: ${JSON.stringify(unmasked.body()).slice(0, 300)}`);
            const plain = rowsOf(unmasked.body());
            for (const field of fields) {
                assert.isTrue(
                    plain.some((row) => hasPath(row, field)),
                    `${route}: "${field}" is not in the answer, so the mask names a wrong path`,
                );
            }

            const masked = await withPolicy(route, withoutTier(real), async () =>
                send(client, grant, await setup({ owner, grant })),
            );
            assert.isBelow(masked.status(), 300, `${route}: ${JSON.stringify(masked.body()).slice(0, 300)}`);
            const rows = rowsOf(masked.body());
            assert.isAbove(rows.length, 0, route);
            for (const field of fields) {
                assert.isFalse(
                    rows.some((row) => hasPath(row, field)),
                    `${route}: "${field}" reached the grant`,
                );
            }
        }

        const audit = await admin().from("admin_audit_log").whereIn("oauth_grant_id", grantIds);
        assert.isAbove(audit.length, 5, "the grant writes above are audited");
        assert.deepEqual(
            audit.filter((row) => row.via !== "mcp").map((row) => row.action),
            [],
            "every audit row of a grant write carries via=mcp",
        );
        const writes = Object.keys(MASK_CASES).filter((route) => MCP_ROUTE_POLICY[route]!.access === "write");
        assert.isAbove(writes.length, 10);
    }).timeout(120_000);
});
