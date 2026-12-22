import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { AiApprovalsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("aiApprovals");

/**
 * Approvals (`docs/mcp.md` §2.4, §4.6, §7.3): the plans AI apps asked a person to approve. Every
 * member sees their own (`ai.connect`); `ai.manage` sees and decides everyone's.
 */
export default async function AiApprovalsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return <AiApprovalsScreen />;
}
