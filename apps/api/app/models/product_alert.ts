import { beforeCreate, belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";
import { randomBytes } from "node:crypto";

import { ProductAlertSchema } from "#database/schema";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";

export type ProductAlertType = "back_in_stock" | "price_drop";
export type ProductAlertStatus = "active" | "fulfilled" | "cancelled";
export type ProductAlertChannel = "sms" | "email";

export const PRODUCT_ALERT_TYPES: readonly ProductAlertType[] = ["back_in_stock", "price_drop"];
export const PRODUCT_ALERT_STATUSES: readonly ProductAlertStatus[] = ["active", "fulfilled", "cancelled"];

/**
 * A shopper's "tell me when it's back" / "tell me when it's cheaper" subscription on one product
 * variant. `token` is the unsubscribe secret carried by the link in every alert message.
 */
export default class ProductAlert extends ProductAlertSchema {
    static table = "product_alerts";

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;

    @belongsTo(() => ProductVariation, { foreignKey: "variationId" })
    declare variation: BelongsTo<typeof ProductVariation>;

    @beforeCreate()
    static assignToken(alert: ProductAlert): void {
        if (!alert.token) alert.token = randomBytes(20).toString("hex");
    }

    /**
     * The channels as a typed list. The column is jsonb: it reads back as an array, but a value just
     * written (as a JSON string, which the pg driver needs for jsonb) is still the string.
     */
    get channelList(): ProductAlertChannel[] {
        let value: unknown = this.channels;
        if (typeof value === "string") {
            try {
                value = JSON.parse(value);
            } catch {
                value = [];
            }
        }
        const raw = Array.isArray(value) ? (value as unknown[]) : [];
        return raw.filter((value): value is ProductAlertChannel => value === "sms" || value === "email");
    }
}
