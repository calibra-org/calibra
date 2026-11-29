import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/** One line of a simulated shopper's cart. */
interface PickedProduct {
    id: number;
    name: string;
    price: number;
    stockBefore: number | null;
}

/**
 * Dev tool: play a real shopper against a RUNNING API, end to end through the mock PSP —
 * add real catalog products to a cart, set the address + the `mock` gateway, submit checkout
 * with an `Idempotency-Key`, and print the mock payment page URL to open in a browser. With
 * `--outcome` it also clicks the page headlessly, follows the callback, and (for `bank_timeout` /
 * `success_delayed`) runs the reconcile path; finally it reports the order, payment attempts and
 * stock from the database.
 *
 *   node ace payments:simulate --tenant=aurora                       # prints the page URL, waits for you
 *   node ace payments:simulate --tenant=aurora --outcome=success
 *   node ace payments:simulate --tenant=aurora --outcome=bank_timeout  # reconcile auto-verifies it
 *
 * Refuses to run in production. Enables the tenant's `mock` gateway row if it is disabled.
 */
export default class PaymentsSimulate extends BaseCommand {
    static commandName = "payments:simulate";
    static description = "Drive a full checkout + mock PSP payment against a running API (dev only)";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Tenant slug (default: aurora)." })
    declare tenant: string;

    @flags.string({
        description:
            "Click this outcome headlessly: success, success_delayed, cancel, insufficient_funds, card_blocked, wrong_pin, bank_timeout, duplicate_callback.",
    })
    declare outcome: string;

    @flags.string({ description: "Base URL of the running API (default: http://<HOST>:<PORT> from env)." })
    declare apiUrl: string;

    @flags.number({ description: "How many different products to put in the cart (default 2)." })
    declare products: number;

    @flags.number({ description: "Settlement delay in seconds for --outcome=success_delayed (default 3)." })
    declare delay: number;

    @flags.number({ description: "Without --outcome: seconds to wait for you to finish on the page (default 300)." })
    declare wait: number;

    async run() {
        const app = (await import("@adonisjs/core/services/app")).default;
        if (app.inProduction) {
            this.logger.error("payments:simulate is a dev tool and refuses to run in production.");
            this.exitCode = 1;
            return;
        }
        const { MOCK_OUTCOMES } = await import("#services/payments/mock_psp/mock_psp_service");
        if (this.outcome && !(MOCK_OUTCOMES as readonly string[]).includes(this.outcome)) {
            this.logger.error(`Unknown outcome "${this.outcome}". One of: ${MOCK_OUTCOMES.join(", ")}`);
            this.exitCode = 1;
            return;
        }

        const db = (await import("@adonisjs/lucid/services/db")).default;
        const { localOrigin } = await import("#services/payments/payment_urls");
        const slug = this.tenant || "aurora";
        const apiUrl = (this.apiUrl || localOrigin()).replace(/\/+$/, "");

        const tenantRow = await db
            .connection("postgres_admin")
            .from("tenants")
            .where("slug", slug)
            .whereNull("deleted_at")
            .first();
        if (!tenantRow) {
            this.logger.error(`Tenant "${slug}" not found. Seed one with \`just seed\` or \`node ace tenant:create ${slug}\`.`);
            this.exitCode = 1;
            return;
        }
        const tenantId = Number(tenantRow.id);

        try {
            const health = await fetch(`${apiUrl}/health`);
            if (!health.ok) throw new Error(`HTTP ${health.status}`);
        } catch (error) {
            this.logger.error(`API not reachable at ${apiUrl} (${(error as Error).message}). Start it first or pass --api-url.`);
            this.exitCode = 1;
            return;
        }

        const prepared = await this.prepareTenant(tenantId, Math.max(1, this.products || 2));
        if (!prepared) return;
        const { gatewayId, regionId, picked } = prepared;

        const shopper = new ShopperSession(apiUrl, slug);
        for (const product of picked) {
            await shopper.call("POST", "/api/v1/cart/items", { product_id: product.id, quantity: 1 });
        }
        await shopper.call("POST", "/api/v1/cart/customer", { country: "IR", region_id: regionId, postcode: "1234567890" });
        await shopper.call("PUT", "/api/v1/checkout", {
            billing_address: {
                first_name: "شبیه‌ساز",
                last_name: "پرداخت",
                address_line_1: "خیابان ولیعصر، پلاک ۱",
                city: "تهران",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "+989121234567",
                email: "simulate@calibra.dev",
            },
            payment_gateway_id: gatewayId,
        });
        const idempotencyKey = `simulate-${Date.now()}`;
        const submit = (await shopper.call("POST", "/api/v1/checkout/submit", undefined, {
            "Idempotency-Key": idempotencyKey,
        })) as {
            data: { order_key: string; order_number: number | string; grand_total?: unknown };
            payment: { redirect_url: string | null };
        };
        const orderKey = submit.data.order_key;
        const paymentUrl = submit.payment.redirect_url;
        this.logger.info(`order ${submit.data.order_number} (${orderKey}) submitted with Idempotency-Key ${idempotencyKey}`);
        if (!paymentUrl) {
            this.logger.error("Checkout returned no redirect_url — is the mock gateway selected and enabled?");
            this.exitCode = 1;
            return;
        }
        this.logger.success(`Mock payment page: ${paymentUrl}`);

        if (!this.outcome) {
            this.logger.info(
                `Open the URL above and pick an outcome. Waiting up to ${this.wait || 300}s for the order to settle…`,
            );
            await this.waitForSettlement(tenantId, orderKey, (this.wait || 300) * 1000);
        } else {
            await this.drive(paymentUrl, this.outcome, tenantId, orderKey);
        }
        await this.report(tenantId, orderKey, picked);
    }

    /** Enable the mock gateway, pick in-stock products, find a region — all inside the tenant's RLS context. */
    private async prepareTenant(
        tenantId: number,
        count: number,
    ): Promise<{ gatewayId: number; regionId: number; picked: PickedProduct[] } | null> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { currentTrx } = await import("#services/tenant_context");
        const { ensureRegisteredGatewayRows } = await import("#services/payments/gateway_catalog");
        const PaymentGateway = (await import("#models/payment_gateway")).default;
        const db = (await import("@adonisjs/lucid/services/db")).default;

        let result: { gatewayId: number; regionId: number; picked: PickedProduct[] } | null = null;
        await forEachTenant(async () => {
            await ensureRegisteredGatewayRows();
            const gateway = await PaymentGateway.query().where("code", "mock").first();
            if (!gateway) {
                this.logger.error("The mock gateway is not registered in this environment.");
                return;
            }
            if (!gateway.enabled) {
                gateway.enabled = true;
                await gateway.save();
                this.logger.info("Enabled the tenant's `mock` payment gateway.");
            }
            const rows = (await currentTrx()
                .from("products as p")
                .innerJoin("inventory_items as i", (join) => join.on("i.product_id", "p.id").andOnNull("i.variation_id"))
                .leftJoin("product_translations as t", (join) => join.on("t.product_id", "p.id").andOnVal("t.locale", "fa"))
                .where("p.type", "simple")
                .where("p.status", "publish")
                .whereNull("p.deleted_at")
                .where("i.stock_status", "instock")
                .where((q) => q.where("i.manage_stock", false).orWhere("i.stock_quantity", ">", 3))
                .whereNotNull("p.regular_price")
                .orderBy("p.id", "asc")
                .limit(count)
                .select("p.id", "p.regular_price", "p.sale_price", "t.name", "i.stock_quantity", "i.manage_stock")) as Array<{
                id: number | string;
                regular_price: number | string;
                sale_price: number | string | null;
                name: string | null;
                stock_quantity: number;
                manage_stock: boolean;
            }>;
            if (rows.length === 0) {
                this.logger.error("No in-stock simple products in this tenant. Seed a catalog first.");
                return;
            }
            const region = await db.from("regions").where("country_code", "IR").where("code", "IR-23").first();
            const fallbackRegion = region ?? (await db.from("regions").where("country_code", "IR").orderBy("id").first());
            result = {
                gatewayId: Number(gateway.id),
                regionId: Number(fallbackRegion?.id),
                picked: rows.map((row) => ({
                    id: Number(row.id),
                    name: row.name ?? `#${row.id}`,
                    price: Number(row.sale_price ?? row.regular_price),
                    stockBefore: row.manage_stock ? Number(row.stock_quantity) : null,
                })),
            };
        }, tenantId);
        if (!result) this.exitCode = 1;
        return result;
    }

    /** Headless click-through: page → outcome → callback → shopper return (+ reconcile when needed). */
    private async drive(paymentUrl: string, outcome: string, tenantId: number, orderKey: string): Promise<void> {
        const page = await fetch(paymentUrl);
        this.logger.info(`GET payment page → ${page.status}`);
        const form = new URLSearchParams({ outcome, delay_seconds: String(this.delay || 3) });
        const submit = await fetch(paymentUrl, {
            method: "POST",
            body: form,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            redirect: "manual",
        });
        const callback = submit.headers.get("location");
        if (!callback) {
            this.logger.warning(
                `PSP page answered ${submit.status} with no redirect (bank timeout — the shopper never returns).`,
            );
        } else {
            this.logger.info(`PSP → callback: ${callback}`);
            const landing = await fetch(callback, { redirect: "manual" });
            this.logger.success(`Shopper lands on: ${landing.headers.get("location") ?? `(HTTP ${landing.status})`}`);
        }
        if (outcome === "bank_timeout" || outcome === "success_delayed") {
            if (outcome === "success_delayed") {
                const seconds = this.delay || 3;
                this.logger.info(`Waiting ${seconds}s for the bank to settle before reconciling…`);
                await new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 500));
            }
            const outcomeOfReconcile = await this.reconcile(tenantId, orderKey);
            this.logger.success(`payments:reconcile on the attempt → ${outcomeOfReconcile}`);
        }
    }

    private async reconcile(tenantId: number, orderKey: string): Promise<string> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { paymentService } = await import("#services/payment_service");
        const Order = (await import("#models/order")).default;
        let outcome = "skipped";
        await forEachTenant(async () => {
            const order = await Order.query().where("order_key", orderKey).firstOrFail();
            if (order.lastPaymentAttemptId) {
                outcome = await paymentService.reconcileAttempt(Number(order.lastPaymentAttemptId), { expiryMinutes: 0 });
            }
        }, tenantId);
        return outcome;
    }

    private async waitForSettlement(tenantId: number, orderKey: string, timeoutMs: number): Promise<void> {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const status = await this.orderStatus(tenantId, orderKey);
            if (status && status !== "pending") return;
            await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        this.logger.warning("Timed out waiting; the order is still pending (try `node ace payments:reconcile --window=0`).");
    }

    private async orderStatus(tenantId: number, orderKey: string): Promise<string | null> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const Order = (await import("#models/order")).default;
        let status: string | null = null;
        await forEachTenant(async () => {
            const order = await Order.query().where("order_key", orderKey).first();
            status = order ? String(order.status) : null;
        }, tenantId);
        return status;
    }

    private async report(tenantId: number, orderKey: string, picked: PickedProduct[]): Promise<void> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { currentTrx } = await import("#services/tenant_context");
        const Order = (await import("#models/order")).default;
        const PaymentAttempt = (await import("#models/payment_attempt")).default;
        await forEachTenant(async () => {
            const order = await Order.query().where("order_key", orderKey).firstOrFail();
            const attempts = await PaymentAttempt.query().where("order_id", Number(order.id)).orderBy("id", "asc");
            this.logger.info(
                `order #${order.orderNumber}: status=${order.status} grand_total=${order.grandTotal} IRR transaction_id=${order.transactionId ?? "-"}`,
            );
            for (const attempt of attempts) {
                const payload = (attempt.gatewayPayload as Record<string, unknown>) ?? {};
                this.logger.info(
                    `  attempt #${attempt.id}: ${attempt.status} gateway=${attempt.gatewayCodeSnapshot} amount=${attempt.amountMinor} ` +
                        `authority=${attempt.gatewayAuthority ?? "-"} ref=${attempt.gatewayTransactionId ?? "-"} ` +
                        `pan=${(payload.card_pan_masked as string | undefined) ?? "-"} error=${attempt.errorCode ?? "-"}`,
                );
            }
            for (const product of picked) {
                const row = await currentTrx()
                    .from("inventory_items")
                    .where("product_id", product.id)
                    .whereNull("variation_id")
                    .first();
                const now = row?.manage_stock ? Number(row.stock_quantity) : null;
                this.logger.info(`  stock ${product.name}: ${product.stockBefore ?? "∞"} → ${now ?? "∞"}`);
            }
        }, tenantId);
    }
}

/** Minimal storefront-like HTTP client: tenant header + the cart cookie, JSON in/out. */
class ShopperSession {
    private cookie: string | null = null;

    constructor(
        private readonly apiUrl: string,
        private readonly tenant: string,
    ) {}

    async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<unknown> {
        const response = await fetch(`${this.apiUrl}${path}`, {
            method,
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                "Accept-Language": "fa",
                "X-Calibra-Tenant": this.tenant,
                ...(this.cookie ? { Cookie: this.cookie } : {}),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const setCookie = response.headers.getSetCookie?.() ?? [];
        const cart = setCookie.find((c) => c.startsWith("cart_token="));
        if (cart) this.cookie = cart.split(";")[0];
        const text = await response.text();
        if (!response.ok) throw new Error(`${method} ${path} → HTTP ${response.status}: ${text.slice(0, 500)}`);
        return text ? JSON.parse(text) : null;
    }
}
