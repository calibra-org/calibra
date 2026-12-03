import { contentShellProps } from "@raayti/panel-kit/content-width";
import { fillHostClass } from "@raayti/panel-kit/fill-page";
import { PrimaryActionAudit } from "@raayti/panel-kit/primary-action-audit";
import { setRequestLocale } from "next-intl/server";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";

import { CommandProvider } from "#/components/command/command-provider";
import { QueryProvider } from "#/components/QueryProvider";
import { Sidebar } from "#/components/Sidebar";
import { Topbar } from "#/components/Topbar";
import { requireSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { CONSOLE_SHELL_MESSAGES } from "#/lib/i18n/client-namespaces";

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
        <ClientMessages namespaces={CONSOLE_SHELL_MESSAGES}>
            <NuqsAdapter>
                <QueryProvider>
                    <CommandProvider userId={session.userId}>
                        {/**
                         * Document pages scroll the window. A list page (`<FillPage>` from panel-kit) pins the
                         * shell to one viewport instead (`fill-host:` matches through `:has([data-fill-page])`),
                         * makes `<main>` the scroll container and hands the page exactly the height left under
                         * the top bar, so its table scrolls inside its panel and the pager stays in view.
                         *
                         * `<main>` is the content column (`contentShellProps`): `px-4` below `md`; from `md` the
                         * column's rule sets the inline padding (it beats any `md:px-*`): the 24px gutter until a
                         * very wide screen, where it grows to centre the page under `--content-max`
                         * (112rem for a fill page).
                         */}
                        <div className="flex min-h-dvh fill-host:h-dvh fill-host:overflow-hidden">
                            <Sidebar />
                            <div className="flex min-w-0 flex-1 flex-col fill-host:min-h-0">
                                <Topbar name={session.name} email={session.email} />
                                <main
                                    {...contentShellProps}
                                    className={`min-w-0 flex-1 overflow-x-hidden px-4 pt-5 pb-10 fill-host:min-h-0 fill-host:overflow-y-auto ${fillHostClass}`}
                                >
                                    {children}
                                </main>
                            </div>
                        </div>
                        {/** Dev-only: warns when a view shows more than one primary button (design-system spec §7.2). */}
                        <PrimaryActionAudit />
                    </CommandProvider>
                </QueryProvider>
            </NuqsAdapter>
        </ClientMessages>
    );
}
