"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";

/**
 * The storefront Composer from the admin side: what is live on the shop (the Design page and the
 * dashboard card) and the staff's permissions (the Staff page). Editing itself happens on the shop;
 * the admin only opens it (`/api/composer/launch`).
 */

export type ComposerStatus = AdminSchemas["schemas"]["ComposerStatus"];
export type StaffMember = AdminSchemas["schemas"]["StaffMember"];
export type StaffPermission = AdminSchemas["schemas"]["StaffPermission"];

const STATUS_KEY = (locale: string) => ["admin", "composer", "status", { locale }] as const;
const STAFF_KEY = (locale: string) => ["admin", "staff", { locale }] as const;

/** The published design (version, when, by whom), unpublished changes, and whether I may design. */
export function useComposerStatus() {
    const locale = useLocale();
    return useQuery({
        queryKey: STATUS_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: ComposerStatus }>("composer/status", { locale, signal }),
        select: (res) => res.data,
    });
}

/** The shop's admins, owner first, with their permissions. */
export function useStaff() {
    const locale = useLocale();
    return useQuery({
        queryKey: STAFF_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: StaffMember[] }>("staff", { locale, signal }),
        select: (res) => res.data,
    });
}

/**
 * Sets one staff member's full permission set (owner only; the same set is a no-op on the API, so a
 * settled flip-back writes nothing). The cached list adopts the server's row.
 */
export function useUpdateStaffPermissions() {
    const locale = useLocale();
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ id, permissions }: { id: number; permissions: StaffPermission[] }) =>
            apiMutate<{ data: StaffMember }>("PUT", `staff/${id}/permissions`, { locale, body: { permissions } }),
        onSuccess: ({ data }) => {
            client.setQueryData<{ data: StaffMember[] }>(STAFF_KEY(locale), (current) =>
                current ? { data: current.data.map((row) => (row.id === data.id ? data : row)) } : current,
            );
        },
    });
}
