import { contentWidthProps } from "@raayti/panel-kit/content-width";
import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { SettingsNav } from "#/components/SettingsNav";
import { ClientMessages } from "#/lib/i18n/client-messages";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * Shared shell for the store-configuration sections (general settings, tax, shipping, payments).
 * Renders the persistent tab rail beside the active section's content, so the rail stays visible
 * as the operator moves between them — they read as one settings surface, not separate pages. The
 * content column is marked as the floating save bar's centring target, so the bar sits over the form.
 */
export default async function StoreConfigLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Settings"]}>
            {/**
             * A list section (`<FillPage>`, e.g. Sent messages) hands the fill height through the grid (`fill-host:`).
             * The settings surface keeps the document width on every section (`contentWidthProps`), so the rail
             * doesn't move when a list section would otherwise widen the column to the list cap.
             */}
            <div
                {...contentWidthProps("document")}
                className="grid w-full grid-cols-1 gap-5 xl:gap-8 xl:grid-cols-[13rem_minmax(0,1fr)] fill-host:min-h-0 fill-host:flex-1 fill-host:grid-rows-[auto_minmax(0,1fr)] xl:fill-host:grid-rows-[minmax(0,1fr)]"
            >
                <aside className="min-w-0 xl:sticky xl:top-0 xl:self-start">
                    <SettingsNav />
                </aside>
                <div className="min-w-0 fill-host:flex fill-host:min-h-0 fill-host:flex-col" data-action-bar-column="">
                    {children}
                </div>
            </div>
        </ClientMessages>
    );
}
