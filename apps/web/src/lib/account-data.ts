import "server-only";
import type { StorefrontSchemas } from "@calibra/sdk";
import { cache } from "react";

import type { OrderTab, OrderTabCounts } from "#/lib/account-orders";
import { apiServer } from "#/lib/api";
import type { PaginationMeta } from "#/lib/data";
import { isNotFound } from "#/lib/errors";

/**
 * Read loaders for the account area (profile, order tabs, invoice, returns, my reviews). Same
 * contract as `lib/data.ts`: every call goes through {@link apiServer}, per-request `cache()`, and
 * nothing here is cached across requests (the API never caches `/account/*` either).
 */

type Schemas = StorefrontSchemas["schemas"];
export type ShopperProfile = Schemas["ShopperProfile"];
export type AccountOrder = Schemas["AccountOrder"];
export type AccountOrderDetail = Schemas["AccountOrderDetail"];
export type OrderInvoice = Schemas["OrderInvoice"];
export type ReturnRequest = Schemas["ReturnRequest"];
export type ReturnRequestSummary = Schemas["ReturnRequestSummary"];
export type AccountReview = Schemas["AccountReview"];
export type AwaitingReview = Schemas["AwaitingReview"];

const EMPTY_META = (page: number, limit: number): PaginationMeta => ({ page, limit, total: 0, lastPage: 0 });

export const getProfile = cache(async (): Promise<ShopperProfile | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/profile");
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

export const getOrderTabCounts = cache(async (): Promise<OrderTabCounts | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/counts");
        return data?.data ?? null;
    } catch {
        return null;
    }
});

export async function getAccountOrders(
    tab: OrderTab | null,
    page: number,
    limit = 10,
): Promise<{ data: AccountOrder[]; meta: PaginationMeta }> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/orders", {
        params: { query: { page, limit, "sort[]": ["id:desc"], ...(tab ? { tab } : {}) } },
    });
    return data ?? { data: [], meta: EMPTY_META(page, limit) };
}

export const getAccountOrder = cache(async (id: number): Promise<AccountOrderDetail | null> => {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/{id}", { params: { path: { id } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
});

export async function getInvoice(id: number): Promise<OrderInvoice | null> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/orders/{id}/invoice", { params: { path: { id } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

export async function getReturns(page: number, limit = 10): Promise<{ data: ReturnRequest[]; meta: PaginationMeta }> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/returns", {
        params: { query: { page, limit, "sort[]": ["id:desc"] } },
    });
    return data ?? { data: [], meta: EMPTY_META(page, limit) };
}

export async function getReturn(id: number): Promise<ReturnRequest | null> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/account/returns/{id}", { params: { path: { id } } });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

export async function getMyReviews(
    tab: "pending" | "approved" | "rejected" | null,
    page: number,
    limit = 10,
): Promise<{ data: AccountReview[]; meta: PaginationMeta }> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/reviews", {
        params: { query: { page, limit, "sort[]": ["id:desc"], ...(tab ? { tab } : {}) } },
    });
    return data ?? { data: [], meta: EMPTY_META(page, limit) };
}

export async function getAwaitingReviews(): Promise<AwaitingReview[]> {
    const api = await apiServer();
    const { data } = await api.storefront.GET("/api/v1/account/reviews/awaiting");
    return data?.data ?? [];
}
