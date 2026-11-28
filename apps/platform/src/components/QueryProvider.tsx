"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { toast, Toaster } from "#/components/ui/toast";
import { ApiError } from "#/lib/api-client";
import { serverMessage } from "#/lib/errors";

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
export function QueryProvider({ children }: { children: ReactNode }) {
    const tc = useTranslations("Common");
    const [client] = useState(
        () =>
            new QueryClient({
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
