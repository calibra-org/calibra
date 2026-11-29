import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";

import PaymentGateway from "#models/payment_gateway";
import type Product from "#models/product";
import { ensureRegisteredGatewayRows } from "#services/payments/gateway_catalog";
import { findPayment, type MockPayment } from "#services/payments/mock_psp/mock_psp_service";
import { iranRegionId } from "#tests/helpers/orders";
import { resetPhase08 } from "#tests/helpers/payments";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Helpers for driving the full checkout → mock PSP → callback flow over real HTTP. The mock PSP
 * runs inside the same test server (`/__mock/psp/*`), and the `mock` provider reaches it through
 * `fetch` exactly like a real PSP, so these specs exercise the production ZarinPal-dialect code.
 */

/** Origin of the Japa HTTP server (same process); the PSP + callbacks are reached through it. */
export function testServerOrigin(): string {
    return `http://localhost:${process.env.PORT}`;
}

/** Upsert a tenant setting without a request context (the test tenant is the GUC default). */
async function putSetting(group: string, key: string, value: unknown): Promise<void> {
    const now = new Date().toISOString();
    await db
        .table("settings")
        .insert({
            tenant_id: TEST_TENANT_ID,
            group_key: group,
            key,
            value: JSON.stringify(value),
            type: "string",
            created_at: now,
            updated_at: now,
        })
        .onConflict(["tenant_id", "group_key", "key"])
        .merge(["value", "updated_at"]);
}

/**
 * Reset the payment world and enable the `mock` gateway pointed at the test server. Return URLs
 * are cleared so the engine's dev default (the API's own `/__mock/shop/checkout/*` pages) applies.
 */
export async function resetWithMockGateway(settings: Record<string, unknown> = {}): Promise<PaymentGateway> {
    await resetPhase08();
    await ensureRegisteredGatewayRows();
    await putSetting("payments", "callback_base_url", testServerOrigin());
    await putSetting("general", "checkout_return_url_success", "");
    await putSetting("general", "checkout_return_url_failed", "");
    await putSetting("general", "shop_name", "فروشگاه تست");
    await db.from("processed_webhook_events").delete();
    return configureMockGateway(settings);
}

export async function configureMockGateway(settings: Record<string, unknown> = {}): Promise<PaymentGateway> {
    const gateway = await PaymentGateway.findByOrFail("code", "mock");
    gateway.enabled = true;
    gateway.settings = { timeout_ms: 3000, ...settings };
    await gateway.save();
    return gateway;
}

function cartToken(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token");
    return cookie.value;
}

export interface SubmittedCheckout {
    token: string;
    status: number;
    body: {
        data: { id: number; order_key: string; order_number: number; status: string; grand_total: unknown };
        payment: { redirect_url: string | null; method_code: string };
        errors?: Array<{ code: string; reason?: string }>;
    };
}

/**
 * Cart → address → gateway → `POST /checkout/submit` with an Idempotency-Key. The gateway is the
 * mock PSP unless `gatewayCode` picks another enabled one (`cod`, `bank_transfer`).
 */
export async function checkoutWithMock(
    client: ApiClient,
    product: Product,
    options: { quantity?: number; idempotencyKey?: string; gatewayCode?: string } = {},
): Promise<SubmittedCheckout> {
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", options.gatewayCode ?? "mock");
    const seeded = await client
        .post("/api/v1/cart/items")
        .json({ product_id: Number(product.id), quantity: options.quantity ?? 1 });
    const token = cartToken(seeded);
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    const draft = await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({
            billing_address: {
                first_name: "S",
                last_name: "T",
                address_line_1: "Vali-Asr 1",
                city: "Tehran",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "+989121234567",
                email: "shopper@example.test",
            },
            payment_gateway_id: Number(gateway.id),
        });
    draft.assertStatus(200);
    const submit = await client
        .post("/api/v1/checkout/submit")
        .cookie("cart_token", token)
        .header("Idempotency-Key", options.idempotencyKey ?? `psp-${Date.now()}-${Math.random()}`);
    return { token, status: submit.status(), body: submit.body() };
}

/** Path + query of an absolute URL, for the api client (which prefixes its own origin). */
export function pathOf(url: string): string {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
}

/** Authority from a mock StartPay URL. */
export function authorityOf(redirectUrl: string): string {
    return new URL(redirectUrl).pathname.split("/").pop()!;
}

export function mockPayment(redirectUrl: string): MockPayment {
    const payment = findPayment(authorityOf(redirectUrl));
    if (!payment) throw new Error(`mock PSP has no payment for ${redirectUrl}`);
    return payment;
}

/** Click an outcome on the hosted page. Returns the PSP's redirect (the callback URL), or null (bank timeout). */
export async function clickOutcome(client: ApiClient, redirectUrl: string, outcome: string, extra: Record<string, string> = {}) {
    const response = await client
        .post(pathOf(redirectUrl))
        .form({ outcome, ...extra })
        .redirects(0);
    const location = response.header("location") as string | undefined;
    return { status: response.status(), location: location ?? null, text: response.text() };
}

/** Follow the PSP → merchant callback hop; returns where the shopper is sent next. */
export async function followCallback(client: ApiClient, callbackUrl: string): Promise<string> {
    const response = await client.get(pathOf(callbackUrl)).redirects(0);
    if (response.status() !== 302) throw new Error(`callback answered ${response.status()}: ${response.text()}`);
    return response.header("location") as string;
}
