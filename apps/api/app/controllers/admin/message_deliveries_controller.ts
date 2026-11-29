import type { HttpContext } from "@adonisjs/core/http";

import MessageDelivery from "#models/message_delivery";
import { adminMessageDeliveriesView } from "#table_views/admin/message_deliveries";
import MessageDeliveryTransformer from "#transformers/message_delivery_transformer";

const listValidator = adminMessageDeliveriesView.compileStrict();

/**
 * `GET /api/v1/admin/messages` — the shop's outbound message log (SMS + email deliveries with
 * status, attempts and provider ids). Read-only; the messaging engine is the only writer. Never
 * cached: delivery status changes underneath it as reports arrive.
 */
export default class AdminMessageDeliveriesController {
    async index(ctx: HttpContext) {
        const parsed = await ctx.request.validateUsing(listValidator);
        const { data, meta } = await adminMessageDeliveriesView.run<MessageDelivery>(MessageDelivery.query(), parsed);
        return {
            data: data.map((row) => new MessageDeliveryTransformer(row).toObject()),
            meta,
        };
    }
}
