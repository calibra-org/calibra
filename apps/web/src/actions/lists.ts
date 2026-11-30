"use server";

import { cookies } from "next/headers";

import { refreshServerRendered } from "#/actions/refresh-render";
import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { Wishlist } from "#/lib/data";

/**
 * Lists + the heart. The heart writes the default list ("علاقه‌مندی‌ها"); named lists hold anything
 * else. The API answers both "add" and "remove" idempotently, so the client's settle-then-persist
 * heart can always send its final state.
 *
 * A guest's heart is remembered in a short-lived httpOnly cookie ({@link PENDING_FAVORITE_COOKIE})
 * and applied right after OTP sign-in (`verifyOtp` calls {@link applyPendingFavorite}).
 */
const PENDING_FAVORITE_COOKIE = "calibra_pending_favorite";

/** Heart on (`true`) or off (`false`) for a product on the default list. */
export async function setFavorite(productId: number, on: boolean): Promise<ActionResult<{ productId: number; on: boolean }>> {
    try {
        const api = await apiServer();
        if (on) {
            await api.storefront.PUT("/api/v1/account/favorites/{product_id}", { params: { path: { product_id: productId } } });
        } else {
            await api.storefront.DELETE("/api/v1/account/favorites/{product_id}", {
                params: { path: { product_id: productId } },
            });
        }
        return ok({ productId, on });
    } catch (error) {
        return fail(error, "account");
    }
}

/** A guest tapped a heart: remember it for 15 minutes so sign-in can apply it. */
export async function rememberPendingFavorite(productId: number): Promise<void> {
    const store = await cookies();
    store.set(PENDING_FAVORITE_COOKIE, String(Math.trunc(productId)), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 15 * 60,
    });
}

/** Apply (and forget) a heart a guest tapped before signing in. Never fails sign-in. */
export async function applyPendingFavorite(): Promise<boolean> {
    try {
        const store = await cookies();
        const raw = store.get(PENDING_FAVORITE_COOKIE)?.value;
        if (!raw) return false;
        store.delete(PENDING_FAVORITE_COOKIE);
        const productId = Number(raw);
        if (!Number.isInteger(productId) || productId <= 0) return false;
        const api = await apiServer();
        await api.storefront.PUT("/api/v1/account/favorites/{product_id}", { params: { path: { product_id: productId } } });
        return true;
    } catch {
        return false;
    }
}

export async function createList(name: string): Promise<ActionResult<Wishlist>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/account/wishlists", { body: { name: name.trim() } });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function renameList(id: number, name: string): Promise<ActionResult<Wishlist>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.PATCH("/api/v1/account/wishlists/{id}", {
            params: { path: { id } },
            body: { name: name.trim() },
        });
        await refreshServerRendered();
        return ok(data!.data);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function deleteList(id: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/wishlists/{id}", { params: { path: { id } } });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function removeFromList(listId: number, productId: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/wishlists/{id}/items/{product_id}", {
            params: { path: { id: listId, product_id: productId } },
        });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function addToList(listId: number, productId: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.PUT("/api/v1/account/wishlists/{id}/items/{product_id}", {
            params: { path: { id: listId, product_id: productId } },
        });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

export async function moveToList(fromId: number, productId: number, toId: number): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/wishlists/{id}/items/{product_id}/move", {
            params: { path: { id: fromId, product_id: productId } },
            body: { to_wishlist_id: toId },
        });
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}
