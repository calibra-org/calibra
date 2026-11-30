"use server";

import { refreshServerRendered } from "#/actions/refresh-render";
import { type ActionResult, fail, ok } from "#/actions/result";
import { type AddressDraft, addressPayload } from "#/lib/address";
import { apiServer } from "#/lib/api";
import type { CustomerAddress } from "#/lib/data";
import { deliverTo, setDeliverTo } from "#/lib/session";

export async function updateProfile(input: { firstName: string; lastName: string }): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.PUT("/api/v1/account/me", {
            body: { first_name: input.firstName.trim(), last_name: input.lastName.trim() },
        });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error);
    }
}

/**
 * Create (no `id`) or update an address-book entry from the smart form. Returns the saved address
 * (an exact duplicate of an existing one comes back as that one), so checkout can select it at once.
 */
export async function saveAddress(input: { id?: string | null; draft: AddressDraft }): Promise<ActionResult<CustomerAddress>> {
    const body = addressPayload(input.draft);
    try {
        const api = await apiServer();
        const { data } = input.id
            ? await api.storefront.PATCH("/api/v1/account/addresses/{id}", {
                  params: { path: { id: Number(input.id) } },
                  body: { ...body, city: body.city ?? undefined },
              })
            : await api.storefront.POST("/api/v1/account/addresses", { body: { ...body, kind: "shipping" } });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Make an address the default. */
export async function setDefaultAddress(id: string): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/addresses/{id}/default", { params: { path: { id: Number(id) } } });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Delete an address (the API promotes another one to default when needed). */
export async function deleteAddress(id: string): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/addresses/{id}", { params: { path: { id: Number(id) } } });
        const current = await deliverTo();
        if (current.addressId === String(id)) await setDeliverTo({ ...current, addressId: null });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** A short-lived signed URL for one download grant. */
export async function downloadUrl(id: string): Promise<ActionResult<string>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/downloads/{id}/url", { params: { path: { id: Number(id) } } });
        return ok(data!.data.url);
    } catch (error) {
        return fail(error);
    }
}

/** Submit a product review (published after the shop approves it). */
export async function submitReview(input: {
    productId: number;
    name: string;
    email: string;
    rating: number;
    body: string;
}): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/products/{id}/reviews", {
            params: { path: { id: input.productId } },
            body: {
                reviewer_name: input.name.trim(),
                reviewer_email: input.email.trim(),
                rating: Math.min(5, Math.max(1, Math.round(input.rating))),
                body: input.body.trim(),
            },
        });
        return ok(null);
    } catch (error) {
        return fail(error);
    }
}
