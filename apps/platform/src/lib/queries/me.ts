"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend, platformUpload } from "#/lib/api-client";
import type { OperatorProfile } from "#/lib/types";

type Envelope<T> = { data: T };

const ME_KEY = ["platform", "me"] as const;

/** The signed-in operator: name, email, role and profile photo (`GET /platform/me`). */
export function useMe() {
    return useQuery({
        queryKey: ME_KEY,
        queryFn: () => platformGet<Envelope<OperatorProfile>>("me").then((r) => r.data),
        staleTime: 5 * 60_000,
    });
}

/** Sets the operator's photo (`PUT /platform/me/avatar`, field `avatar`); shops see it beside their replies. */
export function useSetMyAvatar() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (file: File) => {
            const form = new FormData();
            form.set("avatar", file);
            return platformUpload<Envelope<OperatorProfile>>("me/avatar", form, "PUT").then((r) => r.data);
        },
        onSuccess: (profile) => {
            queryClient.setQueryData(ME_KEY, profile);
            void queryClient.invalidateQueries({ queryKey: ["support"] });
        },
    });
}

/** Removes the operator's photo (`DELETE /platform/me/avatar`); their initials show again. */
export function useRemoveMyAvatar() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => platformSend<Envelope<OperatorProfile>>("DELETE", "me/avatar").then((r) => r.data),
        onSuccess: (profile) => {
            queryClient.setQueryData(ME_KEY, profile);
            void queryClient.invalidateQueries({ queryKey: ["support"] });
        },
    });
}
