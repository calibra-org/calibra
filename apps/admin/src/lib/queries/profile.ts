"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate, apiUpload } from "./api-client";

/**
 * The signed-in person's profile. TODO: P4-admin moves this screen to `/account` on
 * `/api/v1/staff/me` (`docs/multi-workspace.md` §5.2.6); the legacy `/admin/profile` routes are gone,
 * so these hooks answer 404 until then. Typed as the account object so the screen keeps compiling.
 */
export type AdminProfile = AdminSchemas["schemas"]["StaffAccount"] & {
    last_login_at?: string | null;
    created_at?: string | null;
};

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

export interface UploadAvatarInput {
    /** The (already cropped) photo. */
    file: Blob;
    filename: string;
    onProgress?: (percent: number) => void;
}

/**
 * `POST /admin/profile/avatar` (multipart, with upload progress). Seeds every profile cache entry
 * with the response, so the top bar and the account menu switch to the new photo at once.
 */
export function useUploadAvatar() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<ProfileEnvelope, Error, UploadAvatarInput>({
        mutationFn: ({ file, filename, onProgress }) => {
            const body = new FormData();
            body.append("avatar", file, filename);
            return apiUpload<ProfileEnvelope>("profile/avatar", body, { locale, onProgress });
        },
        onSuccess: (payload) => {
            queryClient.setQueriesData<ProfileEnvelope>({ queryKey: PROFILE_KEY }, () => payload);
            void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
        },
    });
}

/** `DELETE /admin/profile/avatar` — back to initials everywhere. */
export function useRemoveAvatar() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<ProfileEnvelope, Error, void>({
        mutationFn: () => apiMutate<ProfileEnvelope>("DELETE", "profile/avatar", { locale }),
        onSuccess: (payload) => {
            queryClient.setQueriesData<ProfileEnvelope>({ queryKey: PROFILE_KEY }, () => payload);
            void queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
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
