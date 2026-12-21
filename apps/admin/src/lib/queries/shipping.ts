"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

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
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingMethodInput) =>
            apiMutate<{ data: AdminShippingMethod }>("POST", "shipping-methods", { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateShippingMethod() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingMethodInput }) =>
            apiMutate<{ data: AdminShippingMethod }>("PATCH", `shipping-methods/${id}`, { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteShippingMethod() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-methods/${id}`, { shop, locale }),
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
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingZoneInput) =>
            apiMutate<{ data: AdminShippingZone }>("POST", "shipping-zones", { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateShippingZone() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingZoneInput }) =>
            apiMutate<{ data: AdminShippingZone }>("PATCH", `shipping-zones/${id}`, { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteShippingZone() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-zones/${id}`, { shop, locale }),
        onSuccess: invalidate,
    });
}

const zoneMethodsKey = (locale: string, zoneId: number) => [...ROOT, "zone-methods", zoneId, { locale }] as const;

/** The methods a zone offers, in checkout display order; `null` stays idle. */
export function useZoneMethods(zoneId: number | null) {
    const locale = useLocale();
    return useQuery({
        queryKey: zoneMethodsKey(locale, zoneId ?? 0),
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminShippingZoneMethod>>(`shipping-zones/${zoneId}/methods`, { locale, signal }),
        enabled: zoneId !== null,
        select: (res) => res.data ?? [],
    });
}

export function useAddZoneMethod(zoneId: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (body: AdminShippingZoneMethodInput) =>
            apiMutate<{ data: AdminShippingZoneMethod }>("POST", `shipping-zones/${zoneId}/methods`, { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateZoneMethod(zoneId: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminShippingZoneMethodInput }) =>
            apiMutate<{ data: AdminShippingZoneMethod }>("PATCH", `shipping-zones/${zoneId}/methods/${id}`, {
                shop,
                locale,
                body,
            }),
        onSuccess: invalidate,
    });
}

export function useRemoveZoneMethod(zoneId: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `shipping-zones/${zoneId}/methods/${id}`, { shop, locale }),
        onSuccess: invalidate,
    });
}

/** Persists a new display order; the cache is updated optimistically so the list doesn't jump. */
export function useReorderZoneMethods(zoneId: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    const invalidate = useInvalidateShipping();
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<ListEnvelope<AdminShippingZoneMethod>>("POST", `shipping-zones/${zoneId}/methods/reorder`, {
                shop,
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
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminDeliverySlotConfigInput) =>
            apiMutate<{ data: AdminDeliverySlotConfig }>("PUT", `shipping-methods/${methodId}/delivery-slots`, {
                shop,
                locale,
                body,
            }),
        onSuccess: (res) => {
            qc.setQueryData(deliverySlotsKey(locale, methodId), res);
            void qc.invalidateQueries({ queryKey: [...ROOT, "methods"] });
        },
    });
}

export type AdminShippingCarrier = AdminSchemas["schemas"]["AdminShippingCarrier"];
export type AdminShippingCalendar = AdminSchemas["schemas"]["AdminShippingCalendar"];
export type AdminShippingEstimatePreview = AdminSchemas["schemas"]["AdminShippingEstimatePreview"];
export type AdminShippingEstimatePreviewInput = AdminSchemas["schemas"]["AdminShippingEstimatePreviewInput"];
export type DeliveryMode = AdminShippingMethod["delivery_mode"];

/** The carrier registry the method editor picks from (brand names, default titles, typical transit). */
export function useShippingCarriers() {
    const locale = useLocale();
    return useQuery({
        queryKey: [...ROOT, "carriers", { locale }],
        queryFn: ({ signal }) => apiGet<ListEnvelope<AdminShippingCarrier>>("shipping-carriers", { locale, signal }),
        select: (res) => res.data ?? [],
        staleTime: 60 * 60 * 1000,
    });
}

const calendarKey = (locale: string) => [...ROOT, "calendar", { locale }] as const;

/** The shop's dispatch calendar (working weekdays + holidays) behind every delivery estimate. */
export function useShippingCalendar() {
    const locale = useLocale();
    return useQuery({
        queryKey: calendarKey(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminShippingCalendar }>("shipping-calendar", { locale, signal }),
        select: (res) => res.data,
    });
}

/** Saves the whole calendar; the API treats a same-value save as a no-op. */
export function useSaveShippingCalendar() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminShippingCalendar) =>
            apiMutate<{ data: AdminShippingCalendar }>("PUT", "shipping-calendar", { shop, locale, body }),
        onSuccess: (res) => {
            qc.setQueryData(calendarKey(locale), res);
            void qc.invalidateQueries({ queryKey: [...ROOT, "estimate-preview"] });
        },
    });
}

/**
 * What a shopper ordering now would be told for these (unsaved) method settings — the API computes
 * it against the saved shop calendar. `null` input (nothing to preview) disables the query.
 */
export function useEstimatePreview(input: AdminShippingEstimatePreviewInput | null) {
    const locale = useLocale();
    const shop = useShopSlug();
    return useQuery({
        queryKey: [...ROOT, "estimate-preview", input, { locale }],
        enabled: input !== null,
        queryFn: () =>
            apiMutate<{ data: AdminShippingEstimatePreview }>("POST", "shipping-methods/estimate-preview", {
                shop,
                locale,
                body: input,
            }),
        select: (res) => res.data,
        placeholderData: (previous) => previous,
    });
}
