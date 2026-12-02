import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { QueryProvider } from "#/components/QueryProvider";
import { requireSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { CONSOLE_SHELL_MESSAGES } from "#/lib/i18n/client-namespaces";

/**
 * Chrome-less shell for printable pages (invoice print view): the same session guard and React Query
 * provider as the console, but no sidebar / top bar so the page prints clean.
 */
export default async function PrintLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    await requireSession(locale);
    return (
        <ClientMessages namespaces={CONSOLE_SHELL_MESSAGES}>
            <QueryProvider>
                <main className="min-h-dvh bg-white">{children}</main>
            </QueryProvider>
        </ClientMessages>
    );
}
