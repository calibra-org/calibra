import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { AiActivityScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("aiActivity");

/**
 * AI activity (`docs/mcp.md` §2.4, §4.5): what the member's AI connections did (everyone's with
 * `ai.manage`), and the connections made and ended. Every member (`ai.connect`).
 */
export default async function AiActivityPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return <AiActivityScreen />;
}
