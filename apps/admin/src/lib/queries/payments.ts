"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminPaymentGateway, LocalizedString, PaymentGatewayCode, PaymentSettingField } from "#/lib/types";

type SdkAdminPaymentGateway = AdminSchemas["schemas"]["AdminPaymentGateway"];

/** PATCH body for `/admin/payment-gateways/:id`; `settings` merges key-by-key server-side. Order is set by drag and drop (`useReorderPaymentGateways`). */
export interface PaymentGatewayUpdate {
    enabled?: boolean;
    settings?: Record<string, string>;
}

/**
 * Display titles for the gateways the platform recognises. The API stores a bare machine `code`
 * (and never a localized title), so the admin UI carries the fa/en label set here. Unknown codes
 * fall back to the raw code in both locales.
 */
const KNOWN_GATEWAY_TITLES: Record<string, LocalizedString> = {
    zarinpal: { fa: "زرین‌پال", en: "Zarinpal" },
    idpay: { fa: "آیدی‌پی", en: "IDPay" },
    nextpay: { fa: "نکست‌پی", en: "NextPay" },
    payir: { fa: "پی‌دات‌آی‌آر", en: "Pay.ir" },
    zibal: { fa: "زیبال", en: "Zibal" },
    mock: { fa: "درگاه آزمایشی", en: "Mock PSP (test)" },
    cod: { fa: "پرداخت در محل", en: "Cash on Delivery" },
    bank_transfer: { fa: "انتقال بانکی", en: "Bank Transfer" },
};

/** Fans a single locale-resolved string out to both locale slots so `value[locale]` access works. */
function dup(value: string | null | undefined): LocalizedString {
    const safe = typeof value === "string" ? value : "";
    return { fa: safe, en: safe };
}

/**
 * Adapts the SDK payment-gateway wire shape into the admin view type. Relocated from the deleted
 * `server-repos.ts` so it runs client-side; identical semantics.
 */
export function toAdminPaymentGateway(g: SdkAdminPaymentGateway): AdminPaymentGateway {
    const provider = g.provider ?? null;
    const titles = provider?.display_name ?? KNOWN_GATEWAY_TITLES[g.code] ?? { fa: g.code, en: g.code };
    const settings: Record<string, string> = {};
    for (const [k, v] of Object.entries(g.settings ?? {})) settings[k] = v === null || v === undefined ? "" : String(v);
    return {
        id: g.id,
        code: g.code as PaymentGatewayCode,
        title: titles,
        description: dup(""),
        enabled: Boolean(g.enabled),
        ordering: g.ordering ?? 0,
        supportsRefunds: Boolean((g.supports as Record<string, unknown>)?.refunds ?? false),
        implementationStatus: g.implementation_status === "live" ? "live" : "stub",
        devOnly: Boolean(provider?.dev_only),
        settingsSchema: (provider?.settings_schema ?? []) as PaymentSettingField[],
        settings,
        callbackUrl: typeof g.callback_url === "string" && g.callback_url !== "" ? g.callback_url : null,
        offline: provider === null || provider.kind === "offline",
    };
}

interface PaymentGatewaysEnvelope {
    data: SdkAdminPaymentGateway[];
}

const LIST_KEY = (locale: string) => ["admin", "payment-gateways", "list", { locale }] as const;

/**
 * Lists the tenant's payment gateways through the same-origin admin proxy. Shared by the Payments
 * settings screen and the manual-order payment-method picker. Sorted by `ordering` to match the
 * storefront checkout order.
 */
export function usePaymentGateways() {
    const locale = useLocale();
    return useQuery({
        queryKey: LIST_KEY(locale),
        queryFn: ({ signal }) => apiGet<PaymentGatewaysEnvelope>("payment-gateways", { locale, signal }),
        select: (res): AdminPaymentGateway[] =>
            (res.data ?? []).map(toAdminPaymentGateway).sort((a, b) => a.ordering - b.ordering),
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Resolves a single gateway by `code` from the cached list. Returns `undefined` while loading and
 * `null` when the code is unknown, so the detail screen can render a not-found state.
 */
export function usePaymentGateway(code: string) {
    const list = usePaymentGateways();
    const gateway = list.data ? (list.data.find((g) => g.code === code) ?? null) : undefined;
    return { ...list, data: gateway };
}

/**
 * Saves a gateway's enable flag / ordering / settings. Only the keys the operator changed should be
 * sent — masked secrets the operator didn't retype must stay out of the payload. Invalidates the
 * shared gateways list so the table and the detail screen both repaint from the server.
 */
export function useUpdatePaymentGateway() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: PaymentGatewayUpdate }) =>
            apiMutate<{ data: SdkAdminPaymentGateway }>("PATCH", `payment-gateways/${id}`, { shop, locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "payment-gateways"] }),
    });
}

/**
 * Persists the checkout order of the gateways (`POST /admin/payment-gateways/reorder`, every id in
 * its new order). The cached list is reordered on mutate and restored on failure, so the table
 * never jumps; pair it with `useSortableOrder` so a burst of drops sends one request.
 */
export function useReorderPaymentGateways() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    const key = LIST_KEY(locale);
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<PaymentGatewaysEnvelope>("POST", "payment-gateways/reorder", { shop, locale, body: { ids } }),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<PaymentGatewaysEnvelope>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                qc.setQueryData<PaymentGatewaysEnvelope>(key, {
                    ...previous,
                    data: previous.data.map((row) => ({ ...row, ordering: rank.get(row.id) ?? row.ordering })),
                });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "payment-gateways"] }),
    });
}

export type OrderPaymentAttempt = AdminSchemas["schemas"]["AdminPaymentAttempt"];

/**
 * Every payment attempt for one order, newest first — PSP authority, reference id, masked PAN and
 * error code from the payment engine. Always refetched: payment state is financial truth.
 */
export function useOrderPaymentAttempts(orderId: number) {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "payment-attempts", "order", orderId, { locale }] as const,
        queryFn: ({ signal }) =>
            apiGet<{ data: OrderPaymentAttempt[] }>(`payment-attempts?filter[]=order_id:eq:${orderId}&limit=50`, {
                locale,
                signal,
            }),
        select: (res) => res.data ?? [],
        enabled: orderId > 0,
        staleTime: 0,
    });
}

/**
 * The newest payment attempts made through one gateway (the gateway page's «تراکنش‌های اخیر»), each
 * with its order's number. Refetched on focus like every payment truth.
 */
export function useGatewayPaymentAttempts(code: string, limit = 10) {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "payment-attempts", "gateway", code, limit, { locale }] as const,
        queryFn: ({ signal }) =>
            apiGet<{ data: OrderPaymentAttempt[] }>(
                `payment-attempts?filter[]=gateway_code_snapshot:eq:${encodeURIComponent(code)}&limit=${limit}`,
                { locale, signal },
            ),
        select: (res) => res.data ?? [],
        enabled: code !== "",
        staleTime: 0,
    });
}
