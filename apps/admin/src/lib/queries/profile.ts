"use client";

import type { AdminSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "./api-client";

export type AdminProfile = AdminSchemas["schemas"]["AdminProfile"];

const PROFILE_KEY = ["admin", "profile"] as const;

interface ProfileEnvelope {
    data: AdminProfile;
}

/** The signed-in admin's own profile (`GET /admin/profile`). */
export function useProfile() {
    const locale = useLocale() as Locale;
    return useQuery<ProfileEnvelope, Error, AdminProfile>({
        queryKey: [...PROFILE_KEY, { locale }],
        queryFn: () => apiGet<ProfileEnvelope>("profile", { locale }),
        select: (payload) => payload.data,
    });
}

export interface UpdateProfileInput {
    display_name?: string | null;
    email?: string;
    phone?: string | null;
    locale?: "fa" | "en";
}

/** `PATCH /admin/profile`. Seeds the profile cache with the response. */
export function useUpdateProfile() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<ProfileEnvelope, Error, UpdateProfileInput>({
        mutationFn: (body) => apiMutate<ProfileEnvelope>("PATCH", "profile", { locale, body }),
        onSuccess: (payload) => {
            queryClient.setQueriesData<ProfileEnvelope>({ queryKey: PROFILE_KEY }, () => payload);
        },
    });
}

export interface ChangePasswordInput {
    current_password: string;
    password: string;
    password_confirmation: string;
    revoke_other_sessions: boolean;
}

/** `POST /admin/profile/password` — resolves with how many other sessions were signed out. */
export function useChangePassword() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { revoked_sessions: number } }, Error, ChangePasswordInput>({
        mutationFn: (body) => apiMutate("POST", "profile/password", { locale, body }),
    });
}
