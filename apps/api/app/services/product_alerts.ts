import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { shopPathPrefix } from "@raayti/composer/locales";
import { DateTime } from "luxon";

import { ResourceNotFoundException, ShopperRuleException } from "#exceptions/domain_exceptions";
import type Customer from "#models/customer";
import Product from "#models/product";
import ProductAlert, { type ProductAlertChannel, type ProductAlertType } from "#models/product_alert";
import ProductVariation from "#models/product_variation";
import type User from "#models/user";
import { availabilityFor, type LineAvailability } from "#services/cart_line_availability";
import { resolveCurrencyConfig, toMoneyFormatConfig } from "#services/currency_config_service";
import { messagingService } from "#services/messaging/messaging_service";
import { normalizeIranianMobile } from "#services/messaging/phone";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { formatMoney } from "#services/money";
import { currentTenantId, currentTrx, maybeTenantContext } from "#services/tenant_context";

/**
 * Tunables. `batchSize` bounds how many alerts one evaluation pass fulfils before handing the rest
 * to a fresh queue job, so a restock with thousands of waiting shoppers never runs as one giant
 * transaction (each pass is one transaction; the messaging engine's outbox rows ride it).
 */
export const productAlertsConfig = {
    batchSize: 200,
};

export interface SubscribeInput {
    customer: Customer | null;
    user: User | null;
    productId: number;
    variationId: number | null;
    type: ProductAlertType;
    channels: ProductAlertChannel[];
    email?: string | null;
    targetPrice?: number | null;
    locale: string;
}

/** What an alert compares against: the variant's live stock state and today's unit price. */
export interface VariantState {
    availability: LineAvailability;
    price: number | null;
}

/** Live state of one product / variation (the same rules the cart's add-to-cart guard uses). */
export async function variantState(product: Product, variation: ProductVariation | null): Promise<VariantState> {
    const availability = await availabilityFor(product, variation);
    return { availability, price: availability.currentPrice };
}

/** Whether an active alert's condition holds right now. */
export function alertConditionMet(
    alert: Pick<ProductAlert, "type" | "targetPrice" | "baselinePrice">,
    state: VariantState,
    published: boolean,
): boolean {
    if (!published) return false;
    if (alert.type === "back_in_stock") return state.availability.stockStatus !== "out_of_stock";
    if (state.price === null) return false;
    if (alert.targetPrice !== null && alert.targetPrice !== undefined) return state.price <= Number(alert.targetPrice);
    if (alert.baselinePrice !== null && alert.baselinePrice !== undefined) return state.price < Number(alert.baselinePrice);
    return false;
}

async function loadVariant(productId: number, variationId: number | null) {
    const product = await Product.query().where("id", productId).where("status", "publish").whereNull("deleted_at").first();
    if (!product) throw new ResourceNotFoundException("Product not found");
    if (variationId === null) {
        if (product.type === "variable") {
            throw new ShopperRuleException("E_VARIATION_REQUIRED", "Variable products require a variation_id");
        }
        return { product, variation: null };
    }
    const variation = await ProductVariation.query()
        .where("id", variationId)
        .where("product_id", Number(product.id))
        .whereNull("deleted_at")
        .first();
    if (!variation) throw new ShopperRuleException("E_VARIATION_MISMATCH", "Variation does not belong to product");
    return { product, variation };
}

/**
 * Create (or refresh) a shopper's alert on one variant. At most one ACTIVE alert exists per
 * shopper + variant + type: subscribing again updates its channels / target / email instead of
 * duplicating it (`created: false`).
 *
 * Rules: a back-in-stock alert needs the variant to be out of stock (`E_ALERT_IN_STOCK`); a
 * price-drop alert needs a current price, and a target below it (`E_ALERT_TARGET_NOT_LOWER`) when one
 * is given — without a target any drop below today's price fires it. Guests may only subscribe by
 * email (phone numbers are proven through OTP sign-in); SMS needs a phone on the account
 * (`E_ALERT_PHONE_REQUIRED`), email an address (`E_ALERT_EMAIL_REQUIRED`).
 */
export async function subscribeToAlert(input: SubscribeInput): Promise<{ alert: ProductAlert; created: boolean }> {
    const { product, variation } = await loadVariant(input.productId, input.variationId);
    const state = await variantState(product, variation);
    const channels = [...new Set(input.channels)];

    if (input.type === "back_in_stock" && state.availability.stockStatus !== "out_of_stock") {
        throw new ShopperRuleException("E_ALERT_IN_STOCK", "This product is in stock");
    }
    if (input.type === "price_drop") {
        if (state.price === null) throw new ShopperRuleException("E_PRODUCT_PRICELESS", "Product has no price configured");
        if (input.targetPrice !== null && input.targetPrice !== undefined && input.targetPrice >= state.price) {
            throw new ShopperRuleException("E_ALERT_TARGET_NOT_LOWER", "The target price must be below the current price", 422, {
                current_price: state.price,
            });
        }
    }

    const customer = input.customer;
    if (!customer && channels.includes("sms")) {
        throw new ShopperRuleException("E_ALERT_SIGN_IN_REQUIRED", "Sign in to get SMS alerts", 422);
    }
    const phone = customer ? normalizeIranianMobile(input.user?.phone ?? customer.phone ?? null) : null;
    const email = (input.email ?? input.user?.email ?? null)?.trim().toLowerCase() || null;
    if (channels.includes("sms") && !phone) {
        throw new ShopperRuleException("E_ALERT_PHONE_REQUIRED", "A mobile number is required for SMS alerts");
    }
    if (channels.includes("email") && !email) {
        throw new ShopperRuleException("E_ALERT_EMAIL_REQUIRED", "An email address is required for email alerts");
    }

    const active = ProductAlert.query()
        .where("product_id", Number(product.id))
        .where("type", input.type)
        .where("status", "active")
        .where((q) => {
            if (variation === null) q.whereNull("variation_id");
            else q.where("variation_id", Number(variation.id));
        });
    if (customer) active.where("customer_id", Number(customer.id));
    else active.whereNull("customer_id").whereRaw("lower(email) = ?", [email]);
    const existing = await active.forUpdate().first();

    const locale = input.locale === "en" ? "en" : "fa";
    const fields = {
        channels: JSON.stringify(channels),
        targetPrice: input.type === "price_drop" ? (input.targetPrice ?? null) : null,
        email,
        phone,
        locale,
    };
    if (existing) {
        existing.merge(fields);
        await existing.save();
        return { alert: existing, created: false };
    }
    const alert = await ProductAlert.create({
        ...fields,
        customerId: customer ? customer.id : null,
        productId: product.id,
        variationId: variation === null ? null : variation.id,
        type: input.type,
        status: "active",
        baselinePrice: state.price,
    });
    return { alert, created: true };
}

/** Cancel an alert by its unsubscribe token (idempotent). `null` when the token is unknown. */
export async function unsubscribeByToken(token: string): Promise<ProductAlert | null> {
    const alert = await ProductAlert.query().where("token", token).first();
    if (!alert) return null;
    if (alert.status === "active") {
        alert.status = "cancelled";
        alert.cancelledAt = DateTime.utc();
        await alert.save();
    }
    return alert;
}

function productUrl(origin: string, locale: string, productId: number): string {
    return `${origin}${shopPathPrefix(locale)}/product/${productId}`;
}

function unsubscribeUrl(origin: string, locale: string, token: string): string {
    return `${origin}${shopPathPrefix(locale)}/alerts/unsubscribe?token=${token}`;
}

/**
 * Fulfil every active alert on `productIds` whose condition holds now, at most
 * {@link productAlertsConfig.batchSize} per call (oldest first). Each fulfilled alert enqueues its
 * message through the messaging engine — toggles, quiet hours (`holdInQuietHours`), per-recipient
 * SMS limits and after-commit dispatch all apply — with the idempotency key
 * `product_alert:<id>:<type>`, and is marked `fulfilled` in the same transaction, so a replayed
 * evaluation can never notify twice. Requires a tenant context.
 *
 * @returns how many alerts were fulfilled and whether matching alerts may remain beyond the batch.
 */
export async function evaluateProductAlerts(productIds: number[]): Promise<{ notified: number; more: boolean }> {
    const ids = [...new Set(productIds.filter((id) => Number.isFinite(id) && id > 0))];
    if (ids.length === 0) return { notified: 0, more: false };

    const shop = await shopIdentity(currentTenantId());
    const origin = await storefrontUrlFor(shop);
    const money = toMoneyFormatConfig(await resolveCurrencyConfig());
    const products = new Map<number, Product>();
    const variations = new Map<number, ProductVariation>();
    const states = new Map<string, VariantState>();
    let notified = 0;
    let afterId = 0;
    let scanned = 0;

    while (scanned < productAlertsConfig.batchSize * 5) {
        const alerts = await ProductAlert.query()
            .whereIn("product_id", ids)
            .where("status", "active")
            .where("id", ">", afterId)
            .orderBy("id", "asc")
            .limit(productAlertsConfig.batchSize);
        if (alerts.length === 0) return { notified, more: false };
        scanned += alerts.length;

        for (const alert of alerts) {
            afterId = Number(alert.id);
            const productId = Number(alert.productId);
            let product = products.get(productId);
            if (!product) {
                const loaded = await Product.query().where("id", productId).preload("translations").first();
                if (!loaded) continue;
                product = loaded;
                products.set(productId, loaded);
            }
            const variationId = alert.variationId === null ? null : Number(alert.variationId);
            let variation: ProductVariation | null = null;
            if (variationId !== null) {
                variation = variations.get(variationId) ?? (await ProductVariation.query().where("id", variationId).first());
                if (!variation) continue;
                variations.set(variationId, variation);
            }
            const key = `${productId}:${variationId ?? "-"}`;
            let state = states.get(key);
            if (!state) {
                state = await variantState(product, variation);
                states.set(key, state);
            }
            const published = product.status === "publish" && !product.deletedAt && !variation?.deletedAt;
            if (!alertConditionMet(alert, state, published)) continue;

            await fulfil(alert, product, state, { origin, format: (minor) => formatMoney(minor, money) });
            notified += 1;
            if (notified >= productAlertsConfig.batchSize) return { notified, more: true };
        }
    }
    return { notified, more: true };
}

async function fulfil(
    alert: ProductAlert,
    product: Product,
    state: VariantState,
    ctx: { origin: string; format: (minor: number) => string },
): Promise<void> {
    const locale = alert.locale === "en" ? "en" : "fa";
    const translations = product.translations ?? [];
    const name = translations.find((row) => row.locale === locale)?.name ?? translations[0]?.name ?? `#${Number(product.id)}`;
    const type = alert.type === "back_in_stock" ? "product_back_in_stock" : "product_price_drop";
    const oldPrice = alert.baselinePrice === null ? null : Number(alert.baselinePrice);
    await messagingService.enqueue({
        type,
        to: { phone: alert.phone, email: alert.email, locale },
        channels: alert.channelList,
        params: {
            product_name: name,
            product_url: productUrl(ctx.origin, locale, Number(product.id)),
            unsubscribe_url: unsubscribeUrl(ctx.origin, locale, alert.token),
            price: state.price === null ? "" : ctx.format(state.price),
            old_price: oldPrice === null ? "" : ctx.format(oldPrice),
        },
        idempotencyKey: `product_alert:${Number(alert.id)}:${alert.type}`,
        entity: { kind: "product_alert", id: alert.id },
    });
    alert.status = "fulfilled";
    alert.fulfilledAt = DateTime.utc();
    alert.notifiedPrice = state.price;
    await alert.save();
}

/**
 * Queue an alert evaluation for `productIds` once the current transaction commits — the trigger
 * every stock / price write path calls (inventory movements that bring a variant back, the admin
 * stock editor, product + variation price edits, imports). Cheap when nobody is waiting: one indexed
 * existence check, no job. Never throws into the caller's write path.
 */
export async function scheduleProductAlerts(productIds: Array<number | bigint>, trx?: TransactionClientContract): Promise<void> {
    const ids = [...new Set(productIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
    const context = maybeTenantContext();
    if (ids.length === 0 || !context) return;
    try {
        const client = trx ?? currentTrx();
        const waiting = await client
            .from("product_alerts")
            .whereIn("product_id", ids)
            .where("status", "active")
            .select("id")
            .first();
        if (!waiting) return;
        const tenantId = Number(context.tenantId);
        const dispatch = async () => {
            try {
                const { default: EvaluateProductAlertsJob } = await import("#jobs/evaluate_product_alerts_job");
                await EvaluateProductAlertsJob.dispatch({ tenantId, productIds: ids });
            } catch (error) {
                logger.error({ err: error, tenant_id: tenantId }, "product alert dispatch failed");
            }
        };
        if (!client.isCompleted) client.after("commit", dispatch);
        else await dispatch();
    } catch (error) {
        logger.error({ err: error }, "product alert scheduling failed");
    }
}
