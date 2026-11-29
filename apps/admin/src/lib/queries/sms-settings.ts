"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";

export type AdminSmsSettings = AdminSchemas["schemas"]["AdminSmsSettings"];
export type AdminSmsSettingsUpdate = AdminSchemas["schemas"]["AdminSmsSettingsUpdate"];
export type AdminSmsTestResult = AdminSchemas["schemas"]["AdminSmsTestResult"];

const KEY = (locale: string) => ["admin", "settings", "sms", { locale }] as const;

/** The shop's SMS account (own provider vs platform), API key masked. */
export function useSmsSettings() {
    const locale = useLocale();
    return useQuery({
        queryKey: KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminSmsSettings }>("settings/sms", { locale, signal }),
        select: (res) => res.data,
    });
}

/** Saves a partial SMS-account update and refreshes the cached settings. */
export function useUpdateSmsSettings() {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminSmsSettingsUpdate) =>
            apiMutate<{ data: AdminSmsSettings }>("PATCH", "settings/sms", { locale, body }),
        onSuccess: (res) => {
            qc.setQueryData(KEY(locale), res);
        },
    });
}

/** Sends one test SMS through the saved account and returns the provider's verdict. */
export function useSendTestSms() {
    const locale = useLocale();
    return useMutation({
        mutationFn: (to: string) =>
            apiMutate<{ data: AdminSmsTestResult }>("POST", "settings/sms/test", { locale, body: { to } }).then(
                (res) => res.data,
            ),
    });
}
