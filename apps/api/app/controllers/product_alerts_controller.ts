import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ProductAlert, { PRODUCT_ALERT_TYPES } from "#models/product_alert";
import { subscribeToAlert, unsubscribeByToken } from "#services/product_alerts";
import { optionalCustomer, productCards, requireCustomer } from "#services/shopper_context";
import { accountProductAlertsView } from "#table_views/account/product_alerts";
import { ProductAlertTransformer } from "#transformers/product_alert_transformer";

const subscribeValidator = vine.compile(
    vine.object({
        product_id: vine.number().positive(),
        variation_id: vine.number().positive().optional().nullable(),
        type: vine.enum(PRODUCT_ALERT_TYPES),
        channels: vine
            .array(vine.enum(["sms", "email"] as const))
            .minLength(1)
            .maxLength(2),
        email: vine.string().trim().email().maxLength(254).optional().nullable(),
        target_price: vine.number().positive().withoutDecimals().optional().nullable(),
    }),
);
const unsubscribeValidator = vine.compile(vine.object({ token: vine.string().trim().fixedLength(40) }));
const listValidator = accountProductAlertsView.compileStrict({ defaultLimit: 20 });

/**
 * Product alerts — "موجود شد خبرم کن" (back in stock) and "کاهش قیمت را خبرم کن" (price drop).
 *
 * `POST /api/v1/product-alerts` is open to guests (email only) and signed-in shoppers (SMS and/or
 * email); `POST /api/v1/product-alerts/unsubscribe` takes the token from the message link; the
 * shopper's own alerts live under `/api/v1/account/product-alerts`.
 */
export default class ProductAlertsController {
    /** `POST /product-alerts` — subscribe (201) or refresh an existing active alert (200). */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(subscribeValidator);
        const customer = await optionalCustomer(ctx);
        const { alert, created } = await subscribeToAlert({
            customer,
            user: ctx.auth.user ?? null,
            productId: payload.product_id,
            variationId: payload.variation_id ?? null,
            type: payload.type,
            channels: payload.channels,
            email: payload.email ?? null,
            targetPrice: payload.target_price ?? null,
            locale: ctx.i18n.locale,
        });
        ctx.response.status(created ? 201 : 200);
        return { data: new ProductAlertTransformer({ alert }).toObject() };
    }

    /** `POST /product-alerts/unsubscribe` — cancel by the message link's token (idempotent). */
    async unsubscribe(ctx: HttpContext) {
        const { token } = await ctx.request.validateUsing(unsubscribeValidator);
        const alert = await unsubscribeByToken(token);
        if (!alert) throw new ResourceNotFoundException("Alert not found");
        const cards = await productCards([Number(alert.productId)], ctx.i18n.locale);
        return { data: new ProductAlertTransformer({ alert, product: cards.get(Number(alert.productId)) ?? null }).toObject() };
    }

    /** `GET /account/product-alerts` — the shopper's alerts with product cards (TableView). */
    async index(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const parsed = await listValidator.validate(ctx.request.qs());
        const builder = ProductAlert.query().where("customer_id", Number(customer.id));
        const { data: rows, meta } = await accountProductAlertsView.run<ProductAlert>(builder, parsed);
        const cards = await productCards(
            rows.map((row) => Number(row.productId)),
            ctx.i18n.locale,
        );
        return {
            data: rows.map((alert) =>
                new ProductAlertTransformer({ alert, product: cards.get(Number(alert.productId)) ?? null }).toObject(),
            ),
            meta,
        };
    }

    /** `DELETE /account/product-alerts/:id` — cancel one of the shopper's alerts. */
    async destroy(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const id = Number(ctx.params.id);
        const alert = Number.isInteger(id)
            ? await ProductAlert.query().where("id", id).where("customer_id", Number(customer.id)).first()
            : null;
        if (!alert) throw new ResourceNotFoundException("Alert not found");
        await unsubscribeByToken(alert.token);
        return ctx.response.noContent();
    }
}
