import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { AnalyticsChrome } from "#/views/analytics/components/analytics-chrome";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

export default async function AnalyticsLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Analytics"]}>
            <AnalyticsChrome>{children}</AnalyticsChrome>
        </ClientMessages>
    );
}
