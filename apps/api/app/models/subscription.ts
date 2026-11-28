import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { SubscriptionSchema } from "#database/schema";
import Tenant from "#models/tenant";

/**
 * A shop's subscription (global control-plane data, one row per tenant). Writes go through
 * `SubscriptionService`; the model exists so the console list can ride the TableView primitive.
 */
export default class Subscription extends SubscriptionSchema {
    static table = "subscriptions";

    @belongsTo(() => Tenant)
    declare tenant: BelongsTo<typeof Tenant>;
}
