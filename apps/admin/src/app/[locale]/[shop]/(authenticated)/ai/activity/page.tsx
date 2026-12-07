import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiActivityView } from "#/views/ai/activity/ai-activity-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ai.activity" });
    return { title: t("title") };
}

/**
 * AI activity (`docs/mcp.md` §2.4, §4.5): what the member's AI connections did (everyone's with
 * `ai.manage`), and the connections made and ended. Every member (`ai.connect`).
 */
export default async function AiActivityPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return (
        <ClientMessages namespaces={["ai.activity", "ai.common"]}>
            <AiActivityView />
        </ClientMessages>
    );
}
