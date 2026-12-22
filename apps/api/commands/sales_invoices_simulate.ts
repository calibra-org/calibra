import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { HttpContext } from "@adonisjs/core/http";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/** The document the command made and sent, and what it needs to follow it. */
interface SentDocument {
    invoiceId: number;
    token: string;
    gatewayId: number;
    regionId: number | null;
    products: SimulatedProduct[];
}

/** A catalog row of the document and its stock before the sale (`null`: not counted). */
interface SimulatedProduct {
    id: number;
    variationId: number | null;
    name: string;
    stockBefore: number | null;
}

/**
 * Dev tool: sell by phone against a RUNNING API, end to end through the mock PSP. It makes a proforma
 * that uses every part of the money (a simple product at its default price, a variation when the shop
 * has one, a custom row, row and document discounts, VAT on top, shipping), sends it (no SMS), opens
 * its link as the customer, types the delivery address there, starts the payment with an `Idempotency-Key`, and prints the mock payment page. With `--outcome` it clicks
 * that page headlessly and follows the callback back to the document (`bank_timeout` and
 * `success_delayed` settle through reconcile). Finally it reports the document, its history, the order
 * with its address and total beside the document's, the payment attempts and the stock.
 *
 *   node ace sales-invoices:simulate --tenant=aurora                    # prints the page URL, waits for you
 *   node ace sales-invoices:simulate --tenant=aurora --outcome=success
 *   node ace sales-invoices:simulate --tenant=aurora --outcome=cancel
 *
 * Refuses to run in production. Enables the tenant's `mock` gateway row if it is disabled.
 */
export default class SalesInvoicesSimulate extends BaseCommand {
    static commandName = "sales-invoices:simulate";
    static description = "Send a sales invoice and pay it through the mock PSP against a running API (dev only)";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Tenant slug (default: aurora)." })
    declare tenant: string;

    @flags.string({
        description:
            "Click this outcome headlessly: success, success_delayed, cancel, insufficient_funds, card_blocked, wrong_pin, bank_timeout, duplicate_callback.",
    })
    declare outcome: string;

    @flags.string({ description: "Base URL of the running API (default: http://<HOST>:<PORT> from env)." })
    declare apiUrl: string;

    @flags.number({ description: "Settlement delay in seconds for --outcome=success_delayed (default 3)." })
    declare delay: number;

    @flags.number({ description: "Without --outcome: seconds to wait for you to finish on the page (default 300)." })
    declare wait: number;

    private fail(message: string): void {
        this.logger.error(message);
        this.exitCode = 1;
    }

    async run() {
        const app = (await import("@adonisjs/core/services/app")).default;
        if (app.inProduction) return this.fail("sales-invoices:simulate is a dev tool and refuses to run in production.");
        const { MOCK_OUTCOMES } = await import("#services/payments/mock_psp/mock_psp_service");
        if (this.outcome && !(MOCK_OUTCOMES as readonly string[]).includes(this.outcome)) {
            return this.fail(`Unknown outcome "${this.outcome}". One of: ${MOCK_OUTCOMES.join(", ")}`);
        }

        const db = (await import("@adonisjs/lucid/services/db")).default;
        const { localOrigin } = await import("#services/payments/payment_urls");
        const slug = this.tenant || "aurora";
        const apiUrl = (this.apiUrl || localOrigin()).replace(/\/+$/, "");
        const tenants = db.connection("postgres_admin").from("tenants");
        const tenant = await tenants.where("slug", slug).whereNull("deleted_at").first();
        if (!tenant) return this.fail(`Tenant "${slug}" not found. Seed one with \`just seed\`.`);
        const tenantId = Number(tenant.id);
        const healthy = await fetch(`${apiUrl}/health`).then(
            (response) => response.ok,
            () => false,
        );
        if (!healthy) return this.fail(`API not reachable at ${apiUrl}. Start it first or pass --api-url.`);

        const sent = await this.sendDocument(tenantId);
        if (!sent) return;
        const path = `/api/v1/storefront/sales-invoices/${sent.token}`;
        const call = async (method: string, target: string, body?: unknown) => {
            const response = await fetch(`${apiUrl}${target}`, {
                method,
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json",
                    "Accept-Language": "fa",
                    "X-Raayti-Tenant": slug,
                    "User-Agent": "Mozilla/5.0 (Linux; Android 14) SalesInvoicesSimulate",
                    "Idempotency-Key": `simulate-${Date.now()}`,
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            const text = await response.text();
            if (!response.ok) {
                /** The path carries the payable link, so only the route is printed. */
                const route = target.replace(sent.token, "<token>");
                throw new Error(`${method} ${route} → HTTP ${response.status}: ${text.slice(0, 500)}`);
            }
            return text ? JSON.parse(text) : null;
        };

        const opened = (await call("GET", path)) as { data: { version: number; state: string } };
        await call("POST", `${path}/view`, { version: opened.data.version });
        this.logger.info(`customer opened the link: state=${opened.data.state} version=${opened.data.version}`);
        await call("POST", `${path}/address`, {
            first_name: "شبیه‌ساز",
            last_name: "فاکتور",
            phone: "09121234567",
            region_id: sent.regionId,
            city: "تهران",
            address_line_1: "خیابان ولیعصر، کوچهٔ لاله",
            plaque: "۱۲",
            postcode: "1234567890",
        });
        this.logger.info("customer typed the delivery address");
        const paid = (await call("POST", `${path}/pay`, {
            payment_gateway_id: sent.gatewayId,
            expected_version: opened.data.version,
        })) as { data: { outcome: string; redirect_url?: string } };
        if (!paid.data.redirect_url) {
            this.fail(`The payment did not start: ${JSON.stringify(paid.data)}`);
        } else {
            this.logger.success(`Mock payment page: ${paid.data.redirect_url}`);
            if (this.outcome) await this.drive(paid.data.redirect_url, tenantId, sent.invoiceId);
            else await this.waitForSettlement(tenantId, sent.invoiceId);
        }
        await this.report(tenantId, sent);
    }

    /** A proforma with every kind of row, discount, VAT and shipping, sent by the shop's first member. */
    private async sendDocument(tenantId: number): Promise<SentDocument | null> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { currentTrx } = await import("#services/tenant_context");
        const { ensureRegisteredGatewayRows } = await import("#services/payments/gateway_catalog");
        const { createSalesInvoice } = await import("#services/sales_invoices/invoice_service");
        const { sendSalesInvoice } = await import("#services/sales_invoices/sending");
        const { randomUUID } = await import("node:crypto");
        const PaymentGateway = (await import("#models/payment_gateway")).default;
        const User = (await import("#models/user")).default;

        let sent: SentDocument | null = null;
        await forEachTenant(async () => {
            await ensureRegisteredGatewayRows();
            const gateway = await PaymentGateway.query().where("code", "mock").first();
            if (!gateway) return this.fail("The mock gateway is not registered in this environment.");
            if (!gateway.enabled) {
                gateway.enabled = true;
                await gateway.save();
                this.logger.info("Enabled the tenant's `mock` payment gateway.");
            }
            const member = await User.query().whereIn("role", ["owner", "admin", "staff"]).whereNull("deleted_at").first();
            if (!member) return this.fail("This tenant has no member to send the document.");
            /** Published, priced rows on the shelf: of simple products, or of the variations of variable ones. */
            const onShelf = (variable: boolean) => {
                const query = currentTrx()
                    .from("inventory_items as i")
                    .innerJoin("products as p", "p.id", "i.product_id")
                    .leftJoin("product_translations as t", (join) => join.on("t.product_id", "p.id").andOnVal("t.locale", "fa"))
                    .where("p.type", variable ? "variable" : "simple")
                    .where("p.status", "publish")
                    .whereNull("p.deleted_at")
                    .where("i.stock_status", "instock")
                    .where((q) => q.where("i.manage_stock", false).orWhere("i.stock_quantity", ">", 3))
                    .orderBy("i.manage_stock", "desc")
                    .orderBy("i.id", "asc")
                    .select("p.id", "i.variation_id", "t.name", "i.stock_quantity", "i.manage_stock");
                if (!variable) return query.whereNull("i.variation_id").where("p.regular_price", ">", 0).first();
                return query
                    .innerJoin("product_variations as v", "v.id", "i.variation_id")
                    .where("v.status", "active")
                    .whereNull("v.deleted_at")
                    .where("v.regular_price", ">", 0)
                    .first();
            };
            const simple = await onShelf(false);
            if (!simple) return this.fail("No in-stock simple products in this tenant. Seed a catalog first.");
            const variation = await onShelf(true);
            if (!variation) this.logger.warning("No in-stock variation in this tenant: the document has no variation row.");
            const region = await currentTrx()
                .from("regions")
                .where("country_code", "IR")
                .whereNull("parent_id")
                .orderBy("id")
                .select("id")
                .first();

            const ctx = {
                auth: { user: member },
                i18n: { locale: "fa" },
                request: { ip: () => "127.0.0.1" },
                logger: { warn: (_details: unknown, message: string) => this.logger.warning(message) },
            } as unknown as HttpContext;
            const { invoice } = await createSalesInvoice(ctx, {
                client_ref: randomUUID(),
                kind: "proforma",
                buyer: { first_name: "شبیه‌ساز", last_name: "فاکتور", phone: "09121234567" },
                lines: [
                    {
                        kind: "product",
                        product_id: Number(simple.id),
                        quantity_milli: 2000,
                        discount: { kind: "percent", value: 1000 },
                    },
                    ...(variation
                        ? [
                              {
                                  kind: "product" as const,
                                  product_id: Number(variation.id),
                                  variation_id: Number(variation.variation_id),
                                  quantity_milli: 1000,
                              },
                          ]
                        : []),
                    { kind: "custom", name: "نصب و راه‌اندازی", unit: "ساعت", quantity_milli: 1500, unit_price: 200_000 },
                ],
                discount: { kind: "percent", value: 500 },
                tax_enabled: true,
                prices_include_tax: false,
                shipping: { mode: "amount", title: "پیک", amount: 400_000 },
            });
            const { link } = await sendSalesInvoice(ctx, Number(invoice.id), { sms: false, save_buyer_profile: false });
            sent = {
                invoiceId: Number(invoice.id),
                token: link!.url.split("/i/")[1]!,
                gatewayId: Number(gateway.id),
                regionId: region ? Number(region.id) : null,
                products: [simple, variation].filter(Boolean).map((row) => ({
                    id: Number(row.id),
                    variationId: row.variation_id === null ? null : Number(row.variation_id),
                    name: row.name ?? `#${row.id}`,
                    stockBefore: row.manage_stock ? Number(row.stock_quantity) : null,
                })),
            };
            this.logger.info(`sent proforma ${invoice.proformaNumber} for ${Number(invoice.grandTotal)} IRR: ${link!.url}`);
        }, tenantId);
        return sent;
    }

    /** Headless click-through: page → outcome → callback → back on the document (+ reconcile when needed). */
    private async drive(paymentUrl: string, tenantId: number, invoiceId: number): Promise<void> {
        const seconds = this.delay || 3;
        const submit = await fetch(paymentUrl, {
            method: "POST",
            body: new URLSearchParams({ outcome: this.outcome, delay_seconds: String(seconds) }),
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            redirect: "manual",
        });
        const callback = submit.headers.get("location");
        if (callback) {
            const landing = await fetch(callback, { redirect: "manual" });
            this.logger.success(`Customer lands on: ${landing.headers.get("location") ?? `(HTTP ${landing.status})`}`);
        } else {
            this.logger.warning(`PSP page answered ${submit.status} with no redirect (the customer never returns).`);
        }
        if (this.outcome !== "bank_timeout" && this.outcome !== "success_delayed") return;
        if (this.outcome === "success_delayed") await new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 500));
        const { forEachTenant } = await import("#services/tenant_runner");
        const { paymentService } = await import("#services/payment_service");
        const { paymentStates } = await import("#services/sales_invoices/payment_state");
        const SalesInvoice = (await import("#models/sales_invoice")).default;
        await forEachTenant(async () => {
            const invoice = await SalesInvoice.findOrFail(invoiceId);
            const attempt = (await paymentStates([invoice])).get(invoiceId)!.attempt;
            if (!attempt) return;
            const outcome = await paymentService.reconcileAttempt(attempt.id, { expiryMinutes: 0 });
            this.logger.success(`payments:reconcile on the attempt → ${outcome}`);
        }, tenantId);
    }

    private async waitForSettlement(tenantId: number, invoiceId: number): Promise<void> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { paymentStates } = await import("#services/sales_invoices/payment_state");
        const SalesInvoice = (await import("#models/sales_invoice")).default;
        const limit = this.wait || 300;
        this.logger.info(`Open the URL above and pick an outcome. Waiting up to ${limit}s for the payment to settle…`);
        const deadline = Date.now() + limit * 1000;
        while (Date.now() < deadline) {
            let paying = true;
            await forEachTenant(async () => {
                const invoice = await SalesInvoice.findOrFail(invoiceId);
                paying = (await paymentStates([invoice])).get(invoiceId)!.paying;
            }, tenantId);
            if (!paying) return;
            await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        this.logger.warning("Timed out waiting; the payment is still in progress.");
    }

    private async report(tenantId: number, sent: SentDocument): Promise<void> {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { currentTrx } = await import("#services/tenant_context");
        const SalesInvoice = (await import("#models/sales_invoice")).default;
        const Order = (await import("#models/order")).default;
        const PaymentAttempt = (await import("#models/payment_attempt")).default;
        await forEachTenant(async () => {
            const invoice = await SalesInvoice.query().where("id", sent.invoiceId).preload("events").firstOrFail();
            this.logger.info(
                `document #${invoice.id}: status=${invoice.status} kind=${invoice.kind} proforma=${invoice.proformaNumber ?? "-"} ` +
                    `invoice=${invoice.invoiceNumber ?? "-"} grand_total=${invoice.grandTotal} IRR`,
            );
            this.logger.info(
                `  history: ${invoice.events
                    .map((event) => event.type)
                    .toReversed()
                    .join(" → ")}`,
            );
            if (invoice.orderId !== null) {
                const order = await Order.findOrFail(Number(invoice.orderId));
                this.logger.info(
                    `order #${order.orderNumber}: status=${order.status} grand_total=${order.grandTotal} IRR ` +
                        `transaction_id=${order.transactionId ?? "-"}`,
                );
                if (Number(order.grandTotal) !== Number(invoice.grandTotal)) {
                    this.fail("The order's total is not the document's.");
                }
                const address = await currentTrx()
                    .from("order_addresses as a")
                    .leftJoin("region_translations as r", (join) =>
                        join.on("r.region_id", "a.region_id").andOnVal("r.locale", "fa"),
                    )
                    .where("a.order_id", Number(order.id))
                    .where("a.kind", "shipping")
                    .select(
                        "a.first_name",
                        "a.last_name",
                        "r.name as region",
                        "a.city",
                        "a.address_line_1",
                        "a.plaque",
                        "a.postcode",
                    )
                    .first();
                const parts = address ? Object.values(address).filter(Boolean).join("، ") : "missing";
                this.logger.info(`  ships to: ${parts}`);
                if (!address) this.fail("The order has no delivery address.");
                for (const attempt of await PaymentAttempt.query().where("order_id", Number(order.id)).orderBy("id", "asc")) {
                    this.logger.info(
                        `  attempt #${attempt.id}: ${attempt.status} gateway=${attempt.gatewayCodeSnapshot} ` +
                            `amount=${attempt.amountMinor} error=${attempt.errorCode ?? "-"}`,
                    );
                }
            }
            for (const product of sent.products) {
                const query = currentTrx().from("inventory_items").where("product_id", product.id);
                if (product.variationId === null) query.whereNull("variation_id");
                else query.where("variation_id", product.variationId);
                const stock = await query.first();
                const now = stock?.manage_stock ? Number(stock.stock_quantity) : null;
                this.logger.info(`  stock ${product.name}: ${product.stockBefore ?? "∞"} → ${now ?? "∞"}`);
            }
        }, tenantId);
    }
}
