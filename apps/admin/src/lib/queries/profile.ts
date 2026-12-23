"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { staffGet, staffMutate, staffUpload } from "./api-client";

/**
 * The signed-in person's account (`/api/v1/staff/me`, `docs/multi-workspace.md` §5.2.6): one
 * profile for every shop they belong to. Name, locale and photo apply at once; a password, email or
 * phone change applies to every shop (email and phone are two-step: the current password, then a
 * code sent to the new address).
 */
export type AdminProfile = AdminSchemas["schemas"]["StaffAccount"];
export type StaffMe = AdminSchemas["schemas"]["StaffMe"];

const ME_KEY = ["staff", "me"] as const;

interface MeEnvelope {
    data: StaffMe;
}

interface AccountEnvelope {
    data: AdminProfile;
}

/** Writes a fresh account into every cached `/staff/me`. */
function seedAccount(queryClient: ReturnType<typeof useQueryClient>, account: AdminProfile) {
    queryClient.setQueriesData<MeEnvelope>({ queryKey: ME_KEY }, (previous) =>
        previous ? { data: { ...previous.data, account } } : previous,
    );
}

/** `GET /staff/me`: the account, its shops, pending invitations and the shop meter. */
export function useStaffMe() {
    const locale = useLocale() as Locale;
    return useQuery<MeEnvelope, Error, StaffMe>({
        queryKey: [...ME_KEY, { locale }],
        queryFn: () => staffGet<MeEnvelope>("me", { locale }),
        select: (payload) => payload.data,
    });
}

/** The account alone (the account menu, the account page). */
export function useProfile() {
    const locale = useLocale() as Locale;
    return useQuery<MeEnvelope, Error, AdminProfile>({
        queryKey: [...ME_KEY, { locale }],
        queryFn: () => staffGet<MeEnvelope>("me", { locale }),
        select: (payload) => payload.data.account,
    });
}

export interface UpdateProfileInput {
    display_name?: string | null;
    locale?: "fa" | "en";
}

/** `PATCH /staff/me` (name, locale). Seeds the cache with the response. */
export function useUpdateProfile() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<AccountEnvelope, Error, UpdateProfileInput>({
        mutationFn: (body) => staffMutate<AccountEnvelope>("PATCH", "me", { locale, body }),
        onSuccess: (payload) => seedAccount(queryClient, payload.data),
    });
}

export interface UploadAvatarInput {
    /** The (already cropped) photo. */
    file: Blob;
    filename: string;
    onProgress?: (percent: number) => void;
}

/**
 * `PUT /staff/me/avatar` (multipart, with upload progress). Seeds every cached account with the
 * response, so the top bar and the account menu switch to the new photo at once.
 */
export function useUploadAvatar() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<AccountEnvelope, Error, UploadAvatarInput>({
        mutationFn: ({ file, filename, onProgress }) => {
            const body = new FormData();
            body.append("avatar", file, filename);
            return staffUpload<AccountEnvelope>("me/avatar", body, { locale, onProgress });
        },
        onSuccess: (payload) => {
            seedAccount(queryClient, payload.data);
            void queryClient.invalidateQueries({ queryKey: ME_KEY });
        },
    });
}

/** `DELETE /staff/me/avatar` — back to initials everywhere. */
export function useRemoveAvatar() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<AccountEnvelope, Error, void>({
        mutationFn: () => staffMutate<AccountEnvelope>("DELETE", "me/avatar", { locale }),
        onSuccess: (payload) => {
            if (payload?.data) seedAccount(queryClient, payload.data);
            void queryClient.invalidateQueries({ queryKey: ME_KEY });
        },
    });
}

export interface ChangePasswordInput {
    /** The current password, or a `reauth_token` from an SMS code (an account that never set one). */
    current_password?: string;
    reauth_token?: string;
    password: string;
    password_confirmation: string;
}

/** `POST /staff/me/password` — every other session of the account is signed out. */
export function useChangePassword() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { changed: boolean } }, Error, ChangePasswordInput>({
        mutationFn: (body) => staffMutate("POST", "me/password", { locale, body }),
    });
}

export type ContactKind = "email" | "phone";

export interface ContactRequestInput {
    kind: ContactKind;
    value: string;
    /** What proves it is the account holder: the password, or for an email a re-auth token from an SMS code. */
    proof: { current_password: string } | { reauth_token: string };
}

/** Step 1 of an email or phone change: `POST /staff/me/{email|phone}` texts or mails a code to the new address. */
export function useRequestContactChange() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { expires_in: number; destination?: string } }, Error, ContactRequestInput>({
        mutationFn: ({ kind, value, proof }) => staffMutate("POST", `me/${kind}`, { locale, body: { [kind]: value, ...proof } }),
    });
}

export interface ContactConfirmInput {
    kind: ContactKind;
    value: string;
    code: string;
}

/** Step 2: `POST /staff/me/{email|phone}/confirm` swaps the contact and marks it verified. */
export function useConfirmContactChange() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<AccountEnvelope, Error, ContactConfirmInput>({
        mutationFn: ({ kind, value, code }) =>
            staffMutate<AccountEnvelope>("POST", `me/${kind}/confirm`, { locale, body: { [kind]: value, code } }),
        onSuccess: (payload) => {
            seedAccount(queryClient, payload.data);
            void queryClient.invalidateQueries({ queryKey: ME_KEY });
        },
    });
}

/** A five-minute, single-use proof the person holds the account (`POST /staff/auth/reauth`). */
export function useReauth() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { reauth_token: string; expires_in: number } }, Error, { password: string } | { code: string }>({
        mutationFn: (body) => staffMutate("POST", "auth/reauth", { locale, body }),
    });
}

/** Texts a re-auth code to the account's verified phone (`POST /staff/auth/reauth/code`). */
export function useReauthCode() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { expires_in: number; destination?: string } }, Error, void>({
        mutationFn: () => staffMutate("POST", "auth/reauth/code", { locale }),
    });
}
