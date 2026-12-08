import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiSectionChrome } from "#/views/ai/ai-section-chrome";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * The AI section's four tabs share this layout, so the section header and the tab strip stay on
 * screen across a tab switch and only the tab's content reloads. The approval detail sits outside
 * the `(tabs)` group with its own back-arrow header.
 */
export default async function AiTabsLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["ai.common"]}>
            <AiSectionChrome>{children}</AiSectionChrome>
        </ClientMessages>
    );
}
