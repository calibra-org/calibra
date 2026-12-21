import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";

import { viewOrder } from "#abilities/main";
import { OrderStatus } from "#enums/order_status";
import { AccountRuleException } from "#exceptions/domain_exceptions";
import Order from "#models/order";
import ReturnRequest from "#models/return_request";
import { numericParam, requireShopper } from "#services/account/shopper";
import { processMedia, storeProcessed } from "#services/media_storage";
import { listedOrders } from "#services/orders/listed_orders";
import { returnService } from "#services/return_service";
import { currentTenantId } from "#services/tenant_context";
import { accountReturnsView, type AccountReturnsViewQuery } from "#table_views/account/returns";
import ReturnRequestTransformer from "#transformers/return_request_transformer";
import { accountReturnListValidator, createReturnValidator } from "#validators/account/return_validator";

const MESSAGES_PREFIX = "messages.account_validator";

/** Raster formats a phone camera / gallery produces; SVG and anything exotic are refused. */
const PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

/** Relations every return payload reads (items with thumbnails + the order number). */
function withReturnRelations(query: ModelQueryBuilderContract<typeof ReturnRequest, ReturnRequest>) {
    return query
        .preload("order")
        .preload("items", (items) =>
            items
                .orderBy("id", "asc")
                .preload("lineItem", (line) =>
                    line
                        .preload("product", (product) => product.preload("images", (images) => images.preload("media")))
                        .preload("variation", (variation) => variation.preload("image")),
                ),
        );
}

/**
 * `/api/v1/account/returns` + `POST /api/v1/account/orders/:id/returns`. Every read is scoped to
 * the signed-in customer; the request itself is checked against the shop's return window, the
 * delivery date and the units still returnable (see `ReturnService.eligibility`).
 */
export default class AccountReturnsController {
    async index(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const parsed = (await accountReturnListValidator.validate(ctx.request.qs())) as AccountReturnsViewQuery;
        const builder = withReturnRelations(ReturnRequest.query().where("customer_id", Number(customer.id)));
        const { data, meta } = await accountReturnsView.run<ReturnRequest>(builder, parsed);
        return { data: data.map((row) => new ReturnRequestTransformer(row).forShopper()), meta };
    }

    async show(ctx: HttpContext) {
        const row = await this.loadOwned(ctx);
        return { data: new ReturnRequestTransformer(row).forShopper() };
    }

    async store(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const payload = await ctx.request.validateUsing(createReturnValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });
        const orderId = numericParam(ctx.params.id, "Order not found");
        const order = await Order.query()
            .apply(listedOrders)
            .where("id", orderId)
            .whereNot("status", OrderStatus.Draft)
            .whereNull("deleted_at")
            .first();
        if (!order) throw new AccountRuleException("E_NOT_FOUND", "Order not found", 404);
        await ctx.bouncer.authorize(viewOrder, order);

        const ownPrefix = `tenants/${currentTenantId()}/returns/c${customer.id}/`;
        const photos = payload.photos ?? [];
        if (photos.some((key) => !key.startsWith(ownPrefix))) {
            throw new AccountRuleException("E_RETURN_PHOTO_INVALID", "Photo does not belong to this shopper", 422);
        }

        const created = await returnService.create(order, customer, {
            items: payload.items.map((item) => ({ orderLineItemId: item.order_line_item_id, quantity: item.quantity })),
            reason: payload.reason,
            description: payload.description ?? null,
            photos,
        });
        const fresh = await withReturnRelations(ReturnRequest.query().where("id", Number(created.id))).firstOrFail();
        ctx.response.status(201);
        return { data: new ReturnRequestTransformer(fresh).forShopper() };
    }

    /** `POST /api/v1/account/returns/:id/cancel` — withdraw a request the shop hasn't decided on. */
    async cancel(ctx: HttpContext) {
        const row = await this.loadOwned(ctx);
        await returnService.cancel(row);
        const fresh = await withReturnRelations(ReturnRequest.query().where("id", Number(row.id))).firstOrFail();
        return { data: new ReturnRequestTransformer(fresh).forShopper() };
    }

    /**
     * `POST /api/v1/account/returns/photos` — one photo for a return request. Re-encoded to WebP
     * (rotated, capped, metadata stripped) and stored under a random key in the shopper's own
     * prefix; the request body then references the returned key.
     */
    async uploadPhoto(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const file = ctx.request.file("photo", { size: "8mb" });
        const mime = file ? `${file.type ?? ""}/${file.subtype ?? ""}` : "";
        if (!file || !file.isValid || !file.tmpPath || !PHOTO_MIMES.has(mime)) {
            throw new AccountRuleException("E_RETURN_PHOTO_INVALID", "The photo isn't a valid image", 422);
        }
        const processed = await processMedia(await fs.readFile(file.tmpPath), mime, []);
        if (!processed.transcoded) {
            throw new AccountRuleException("E_RETURN_PHOTO_INVALID", "The photo isn't a valid image", 422);
        }
        const keyBase = `tenants/${currentTenantId()}/returns/c${customer.id}/${randomBytes(16).toString("hex")}`;
        const stored = await storeProcessed(keyBase, processed, ".webp");
        ctx.response.status(201);
        return { data: { key: stored.key, url: stored.url } };
    }

    private async loadOwned(ctx: HttpContext): Promise<ReturnRequest> {
        const { customer } = await requireShopper(ctx);
        const id = numericParam(ctx.params.id, "Return not found");
        const row = await withReturnRelations(ReturnRequest.query().where("id", id)).first();
        if (!row || Number(row.customerId) !== Number(customer.id)) {
            throw new AccountRuleException("E_NOT_FOUND", "Return not found", 404);
        }
        return row;
    }
}
