"use server";

import { refreshServerRendered } from "#/actions/refresh-render";
import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { ProductAlert } from "#/lib/data";
import type { AlertChannel, AlertType } from "#/lib/product-alerts";

/**
 * Product alerts: "موجود شد خبرم کن" (back in stock) and "کاهش قیمت را خبرم کن" (price drop). Guests
 * subscribe by email; SMS needs the signed-in shopper's own phone. The API refuses with stable codes
 * (`E_ALERT_*`) that `fail()` turns into the shopper's language.
 */
export async function subscribeAlert(input: {
    productId: number;
    variationId: number | null;
    type: AlertType;
    channels: AlertChannel[];
    email: string | null;
    targetPrice: number | null;
}): Promise<ActionResult<ProductAlert>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/product-alerts", {
            body: {
                product_id: input.productId,
                variation_id: input.variationId,
                type: input.type,
                channels: input.channels,
                email: input.email,
                target_price: input.targetPrice,
            },
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Cancel one of the signed-in shopper's alerts. */
export async function cancelAlert(id: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/product-alerts/{id}", { params: { path: { id } } });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Cancel an alert from the link in its message (no sign-in needed). */
export async function unsubscribeAlert(token: string): Promise<ActionResult<ProductAlert>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/product-alerts/unsubscribe", { body: { token } });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}
