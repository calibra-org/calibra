"use server";

import { refresh } from "next/cache";

import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import { normalizeIranMobile } from "#/lib/phone";

export async function updateProfile(input: { firstName: string; lastName: string }): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.PUT("/api/v1/account/me", {
            body: { first_name: input.firstName.trim(), last_name: input.lastName.trim() },
        });
        refresh();
        return ok(null);
    } catch (error) {
        return fail(error);
    }
}

export interface AddressInput {
    id?: string;
    label: string;
    firstName: string;
    lastName: string;
    phone: string;
    regionId: number | null;
    city: string;
    addressLine1: string;
    addressLine2: string;
    postcode: string;
    isDefault: boolean;
}

function nullable(value: string): string | null {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/** Create (no `id`) or update an address-book entry. */
export async function saveAddress(input: AddressInput): Promise<ActionResult<null>> {
    const body = {
        label: nullable(input.label),
        first_name: input.firstName.trim(),
        last_name: input.lastName.trim(),
        phone: normalizeIranMobile(input.phone) ?? nullable(input.phone),
        region_id: input.regionId,
        city: input.city.trim(),
        address_line_1: input.addressLine1.trim(),
        address_line_2: nullable(input.addressLine2),
        postcode: nullable(input.postcode),
        country: "IR",
        is_default: input.isDefault,
    };
    try {
        const api = await apiServer();
        if (input.id) {
            await api.storefront.PATCH("/api/v1/account/addresses/{id}", { params: { path: { id: Number(input.id) } }, body });
        } else {
            await api.storefront.POST("/api/v1/account/addresses", { body: { ...body, kind: "shipping" } });
        }
        refresh();
        return ok(null);
    } catch (error) {
        return fail(error);
    }
}

export async function deleteAddress(id: string): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/addresses/{id}", { params: { path: { id: Number(id) } } });
        refresh();
        return ok(null);
    } catch (error) {
        return fail(error);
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
