"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";

export type AdminShippingMethod = AdminSchemas["schemas"]["AdminShippingMethod"];
export type AdminShippingMethodInput = AdminSchemas["schemas"]["AdminShippingMethodInput"];
export type AdminShippingZone = AdminSchemas["schemas"]["AdminShippingZone"];
export type AdminShippingZoneInput = AdminSchemas["schemas"]["AdminShippingZoneInput"];
export type AdminShippingZoneLocation = AdminSchemas["schemas"]["AdminShippingZoneLocation"];
export type AdminShippingZoneMethod = AdminSchemas["schemas"]["AdminShippingZoneMethod"];
export type AdminShippingZoneMethodInput = AdminSchemas["schemas"]["AdminShippingZoneMethodInput"];
export type AdminDeliverySlotConfig = AdminSchemas["schemas"]["AdminDeliverySlotConfig"];
export type AdminDeliverySlotConfigInput = AdminSchemas["schemas"]["AdminDeliverySlotConfigInput"];

/** The method code the checkout prices by `min_amount` instead of `cost`. */
export const FREE_SHIPPING_CODE = "free_shipping";

/** Free-shipping thresholds must be a multiple of this (the storefront rate cache's subtotal bucket). */
export const FREE_SHIPPING_STEP_MINOR = 10_000;

interface ListEnvelope<T> {
    data: T[];
}

const ROOT = ["admin", "shipping"] as const;

/** Every shipping write can move zone / method counts, so mutations refresh the whole subtree. */
function useInvalidateShipping() {
    const qc = useQueryClient();
    return () => qc.invalidateQueries({ queryKey: ROOT });
}

/** The tenant's shipping-method catalog with each method's zone count. */
export function useShippingMethods() {
    const locale = useLocale();
    return useQuery({
        queryKey: [...ROOT, "methods", { locale }],
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminShippingMethod>>("shipping-methods", { locale, signal, query: { limit: 500 } }),
        select: (res) => res.data ?? [],
    });
}

export function useCreateShippingMethod() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingMethodInput) =>
            apiMutate<{ data: AdminShippingMethod }>("POST", "shipping-methods", { locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateShippingMethod() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingMethodInput }) =>
            apiMutate<{ data: AdminShippingMethod }>("PATCH", `shipping-methods/${id}`, { locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteShippingMethod() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-methods/${id}`, { locale }),
        onSuccess: invalidate,
    });
}

/** Every zone with its locations and method count; the fallback zone comes last. */
export function useShippingZones() {
    const locale = useLocale();
    return useQuery({
        queryKey: [...ROOT, "zones", { locale }],
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminShippingZone>>("shipping-zones", { locale, signal, query: { limit: 500 } }),
        select: (res) => res.data ?? [],
    });
}

export function useCreateShippingZone() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingZoneInput) =>
            apiMutate<{ data: AdminShippingZone }>("POST", "shipping-zones", { locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateShippingZone() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingZoneInput }) =>
            apiMutate<{ data: AdminShippingZone }>("PATCH", `shipping-zones/${id}`, { locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteShippingZone() {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-zones/${id}`, { locale }),
        onSuccess: invalidate,
    });
}

const zoneMethodsKey = (locale: string, zoneId: number) => [...ROOT, "zone-methods", zoneId, { locale }] as const;

/** The methods a zone offers, in checkout display order. */
export function useZoneMethods(zoneId: number) {
    const locale = useLocale();
    return useQuery({
        queryKey: zoneMethodsKey(locale, zoneId),
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminShippingZoneMethod>>(`shipping-zones/${zoneId}/methods`, { locale, signal }),
        select: (res) => res.data ?? [],
    });
}

export function useAddZoneMethod(zoneId: number) {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingZoneMethodInput) =>
            apiMutate<{ data: AdminShippingZoneMethod }>("POST", `shipping-zones/${zoneId}/methods`, { locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateZoneMethod(zoneId: number) {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingZoneMethodInput }) =>
            apiMutate<{ data: AdminShippingZoneMethod }>("PATCH", `shipping-zones/${zoneId}/methods/${id}`, { locale, body }),
        onSuccess: invalidate,
    });
}

export function useRemoveZoneMethod(zoneId: number) {
    const locale = useLocale();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-zones/${zoneId}/methods/${id}`, { locale }),
        onSuccess: invalidate,
    });
}

/** Persists a new display order; the cache is updated optimistically so the list doesn't jump. */
export function useReorderZoneMethods(zoneId: number) {
    const locale = useLocale();
    const qc = useQueryClient();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<ListEnvelope<AdminShippingZoneMethod>>("POST", `shipping-zones/${zoneId}/methods/reorder`, {
                locale,
                body: { ids },
            }),
        onMutate: (ids) => {
            const key = zoneMethodsKey(locale, zoneId);
            const previous = qc.getQueryData<ListEnvelope<AdminShippingZoneMethod>>(key);
            if (previous) {
                const byId = new Map(previous.data.map((row) => [row.id, row]));
                const reordered = ids.flatMap((id, index) => {
                    const row = byId.get(id);
                    return row ? [{ ...row, ordering: index }] : [];
                });
                qc.setQueryData(key, { ...previous, data: reordered });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(zoneMethodsKey(locale, zoneId), context.previous);
        },
        onSettled: invalidate,
    });
}

const deliverySlotsKey = (locale: string, methodId: number) => [...ROOT, "delivery-slots", methodId, { locale }] as const;

/** A shipping method's delivery calendar + time windows (the defaults when never configured). */
export function useDeliverySlots(methodId: number) {
    const locale = useLocale();
    return useQuery({
        queryKey: deliverySlotsKey(locale, methodId),
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminDeliverySlotConfig }>(`shipping-methods/${methodId}/delivery-slots`, { locale, signal }),
        select: (res) => res.data,
    });
}

/** Saves the whole calendar in one PUT — an explicit "Save" (a discrete commit, not settle-then-persist). */
export function useSaveDeliverySlots(methodId: number) {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminDeliverySlotConfigInput) =>
            apiMutate<{ data: AdminDeliverySlotConfig }>("PUT", `shipping-methods/${methodId}/delivery-slots`, { locale, body }),
        onSuccess: (res) => {
            qc.setQueryData(deliverySlotsKey(locale, methodId), res);
        },
    });
}
