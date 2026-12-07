import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiConnectionsView } from "#/views/ai/connections/ai-connections-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ai.connections" });
    return { title: t("title") };
}

/**
 * AI apps (`docs/mcp.md` §2.4): the apps and personal tokens connected to this shop. Every member
 * (`ai.connect`, staff and up) manages their own; `ai.manage` sees everyone's.
 */
export default async function AiConnectionsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return (
        <ClientMessages namespaces={["ai.connections", "ai.common", "ai.tokens", "Reauth"]}>
            <AiConnectionsView />
        </ClientMessages>
    );
}
