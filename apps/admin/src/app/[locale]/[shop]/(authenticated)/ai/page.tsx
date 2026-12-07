import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { ConnectGuide, TokenGuide } from "#/views/ai/connect/connect-guide";
import { mcpServerUrl } from "#/views/ai/connect/connect-snippets";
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
 * (`ai.connect`, staff and up) manages their own; `ai.manage` sees everyone's. The connection
 * guides (per-client steps and highlighted snippets for this deployment's MCP address, derived from
 * the dashboard host) render here on the server and go to the view as nodes.
 */
export default async function AiConnectionsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    const request = await headers();
    const url = mcpServerUrl(request.get("host") ?? request.get("x-forwarded-host"), request.get("x-forwarded-proto") ?? "https");
    return (
        <ClientMessages namespaces={["ai.connections", "ai.common", "ai.tokens", "ai.connect", "Reauth"]}>
            <AiConnectionsView connectGuide={<ConnectGuide url={url} />} tokenGuide={<TokenGuide url={url} />} />
        </ClientMessages>
    );
}
