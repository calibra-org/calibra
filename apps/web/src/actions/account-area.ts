"use server";

import { refreshServerRendered } from "#/actions/refresh-render";
import { type ActionResult, fail, ok } from "#/actions/result";
import type { AccountReview, ReturnRequest, ShopperProfile } from "#/lib/account-data";
import type { ReturnReason } from "#/lib/account-orders";
import { apiServer } from "#/lib/api";
import { normalizeNationalId } from "#/lib/national-id";

/**
 * Account-area writes: personal info (one field at a time), email verification, order cancel,
 * buy again, returns, and the shopper's own reviews. Each maps API failures to a shopper-facing
 * message through {@link fail} and refreshes the router so server-rendered pages pick up the change.
 */

export interface ProfilePatch {
    firstName?: string;
    lastName?: string;
    nationalId?: string | null;
    birthDate?: string | null;
    gender?: "male" | "female" | null;
    newsletter?: boolean;
}

export async function updateProfileFields(patch: ProfilePatch): Promise<ActionResult<ShopperProfile>> {
    const body: Record<string, unknown> = {};
    if (patch.firstName !== undefined) body.first_name = patch.firstName.trim();
    if (patch.lastName !== undefined) body.last_name = patch.lastName.trim();
    if (patch.nationalId !== undefined)
        body.national_id = patch.nationalId === null ? null : normalizeNationalId(patch.nationalId) || null;
    if (patch.birthDate !== undefined) body.birth_date = patch.birthDate;
    if (patch.gender !== undefined) body.gender = patch.gender;
    if (patch.newsletter !== undefined) body.newsletter = patch.newsletter;
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/account/profile", { body });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function requestEmailChange(email: string): Promise<ActionResult<ShopperProfile>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/profile/email", { body: { email: email.trim() } });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function verifyEmail(token: string): Promise<ActionResult<string>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/email/verify", { body: { token } });
        return ok(data!.data.email);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function cancelOrder(orderId: number, reason: string | null): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/orders/{id}/cancel", {
            params: { path: { id: orderId } },
            body: { reason: reason?.trim() || null },
        });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** "Buy again": the API copies the still-purchasable lines into the cart and reports the rest. */
export async function buyAgain(orderId: number): Promise<ActionResult<{ added: number; skipped: Array<string | null> }>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/cart/reorder", { body: { order_id: orderId } });
        await refreshServerRendered();
        return ok({ added: data!.reorder.added.length, skipped: data!.reorder.skipped.map((s) => s.name) });
    } catch (error) {
        return fail(error, "cart");
    }
}

/** Upload one (already downscaled) photo; the returned key goes into the return request. */
export async function uploadReturnPhoto(form: FormData): Promise<ActionResult<{ key: string; url: string }>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/returns/photos", {
            body: form as never,
            bodySerializer: (body: unknown) => body as FormData,
        });
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function createReturn(input: {
    orderId: number;
    items: Array<{ lineId: number; quantity: number }>;
    reason: ReturnReason;
    description: string;
    photos: string[];
}): Promise<ActionResult<ReturnRequest>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/orders/{id}/returns", {
            params: { path: { id: input.orderId } },
            body: {
                items: input.items
                    .filter((i) => i.quantity > 0)
                    .map((i) => ({ order_line_item_id: i.lineId, quantity: i.quantity })),
                reason: input.reason,
                description: input.description.trim() || null,
                photos: input.photos,
            },
        });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function cancelReturn(returnId: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/returns/{id}/cancel", { params: { path: { id: returnId } } });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

export interface ReviewInput {
    rating: number;
    title: string;
    body: string;
    pros: string[];
    cons: string[];
    recommended: boolean | null;
}

function reviewBody(input: ReviewInput) {
    const clean = (list: string[]) =>
        list
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
            .slice(0, 10);
    return {
        rating: Math.min(5, Math.max(1, Math.round(input.rating))),
        title: input.title.trim() || null,
        body: input.body.trim(),
        pros: clean(input.pros),
        cons: clean(input.cons),
        recommended: input.recommended,
    };
}

export async function createAccountReview(productId: number, input: ReviewInput): Promise<ActionResult<AccountReview>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/reviews", {
            body: { product_id: productId, ...reviewBody(input) },
        });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function updateAccountReview(id: number, input: ReviewInput): Promise<ActionResult<AccountReview>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/account/reviews/{id}", {
            params: { path: { id } },
            body: reviewBody(input),
        });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function deleteAccountReview(id: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/reviews/{id}", { params: { path: { id } } });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}
