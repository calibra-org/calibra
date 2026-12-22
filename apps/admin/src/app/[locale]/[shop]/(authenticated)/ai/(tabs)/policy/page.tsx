import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { AiPolicyView } from "#/views/ai/policy/ai-policy-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("aiPolicy");

/**
 * The shop's AI policy (`docs/mcp.md` §2.4, §4.4): every member reads it (`ai.connect`); only the
 * owner (`ai.policy`) changes it, and the view disables the controls for everyone else.
 */
export default async function AiPolicyPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return (
        <ClientMessages namespaces={["ai.policy", "ai.common", "Roles", "RecordPage.leave"]}>
            <AiPolicyView />
        </ClientMessages>
    );
}
