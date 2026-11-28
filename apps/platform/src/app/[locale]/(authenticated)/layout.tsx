import { setRequestLocale } from "next-intl/server";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";

import { CommandProvider } from "#/components/command/command-provider";
import { QueryProvider } from "#/components/QueryProvider";
import { Sidebar } from "#/components/Sidebar";
import { Topbar } from "#/components/Topbar";
import { requireSession } from "#/lib/auth";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * Authenticated console shell. Guards every route with `requireSession` (bounces to `/login` when
 * the operator cookie is absent), mounts the React Query provider, and wraps everything in the
 * command-palette provider so `⌘K` and the keyboard manager are live on every console route.
 */
export default async function AuthenticatedLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const session = await requireSession(locale);

    return (
        <NuqsAdapter>
            <QueryProvider>
                <CommandProvider userId={session.userId}>
                    <div className="flex min-h-dvh">
                        <Sidebar operatorName={session.name} />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <Topbar name={session.name} email={session.email} />
                            <main className="min-w-0 flex-1 overflow-x-hidden p-6">{children}</main>
                        </div>
                    </div>
                </CommandProvider>
            </QueryProvider>
        </NuqsAdapter>
    );
}
