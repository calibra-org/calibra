"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { toast, Toaster } from "#/components/ui/toast";
import { ApiError } from "#/lib/api-client";
import { serverMessage } from "#/lib/errors";
import { routes } from "#/lib/routes";

declare module "@tanstack/react-query" {
    interface Register {
        mutationMeta: {
            /** The call site renders its own (inline / field-level) error UI — skip the global toast. */
            inlineErrors?: boolean;
            /** Success toast title for non-navigating actions. */
            successMessage?: string;
        };
    }
}

/**
 * Mounts the TanStack Query client for the authenticated console. Scoped to the `(authenticated)`
 * layout so the login route stays out of the React Query bundle. A 30s stale time keeps fleet data
 * fresh without hammering the API on every focus change.
 *
 * The `MutationCache` is the console-wide safety net (C1): every failed mutation toasts the server's
 * first `errors[].message` (falling back to the generic copy) with the HTTP status as a muted line,
 * unless the mutation opts out with `meta.inlineErrors`. `meta.successMessage` gives non-navigating
 * actions a success toast without per-call-site wiring.
 */
/**
 * A query that comes back 401 means the session is gone. A page reused from the router cache
 * (`staleTimes`) never renders on the server, so nothing else would bounce the operator to the
 * sign-in page: do it here, once, with a full load so no state of the old session survives.
 */
let signingOut = false;
function redirectOnUnauthorized(error: unknown): void {
    if (signingOut || typeof window === "undefined") return;
    if (!(error instanceof ApiError) || error.status !== 401) return;
    signingOut = true;
    const prefix = document.documentElement.lang === "en" ? "/en" : "";
    window.location.assign(`${prefix}${routes.login.generate()}`);
}

export function QueryProvider({ children }: { children: ReactNode }) {
    const tc = useTranslations("Common");
    const [client] = useState(
        () =>
            new QueryClient({
                queryCache: new QueryCache({ onError: redirectOnUnauthorized }),
                mutationCache: new MutationCache({
                    onError: (error, _vars, _ctx, mutation) => {
                        if (mutation.meta?.inlineErrors) return;
                        const status = error instanceof ApiError ? error.status : null;
                        toast.add({
                            title: serverMessage(error) ?? tc("error"),
                            description: status !== null ? tc("httpStatus", { status }) : undefined,
                            data: { tone: "error" },
                        });
                    },
                    onSuccess: (_data, _vars, _ctx, mutation) => {
                        const message = mutation.meta?.successMessage;
                        if (message) toast.add({ title: message, data: { tone: "success" } });
                    },
                }),
                defaultOptions: {
                    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
                    mutations: { retry: 0 },
                },
            }),
    );
    return (
        <QueryClientProvider client={client}>
            {children}
            <Toaster />
        </QueryClientProvider>
    );
}
