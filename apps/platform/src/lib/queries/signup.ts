"use client";

import { useQuery } from "@tanstack/react-query";

import { platformGet } from "#/lib/api-client";
import type { SignupDetail, SignupSettings } from "#/lib/types";

import type { Envelope } from "./tenants";

/** A self-serve shop's signup card. `enabled: false` for a console shop (the API would answer 404). */
export function useTenantSignup(id: number | string, enabled: boolean) {
    return useQuery({
        queryKey: ["tenant-signup", String(id)],
        queryFn: () => platformGet<Envelope<SignupDetail>>(`tenants/${id}/signup`).then((r) => r.data),
        enabled,
    });
}

/** The signup settings the api runs with (env-only; read-only in the console). */
export function useSignupSettings() {
    return useQuery({
        queryKey: ["signup-settings"],
        queryFn: () => platformGet<Envelope<SignupSettings>>("signup/settings").then((r) => r.data),
    });
}
