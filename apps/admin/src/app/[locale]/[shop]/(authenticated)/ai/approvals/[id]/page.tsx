import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiApprovalView } from "#/views/ai/approvals/ai-approval-view";
import { PLAN_ID_RE } from "#/views/ai/approvals/plan-model";

interface PageProps {
    params: Promise<{ locale: string; shop: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ai.approvals" });
    return { title: t("detail.title") };
}

/**
 * One approval (`docs/mcp.md` §4.6, §7.3), by its `mpl_…` handle: the API decides who may see it
 * (the requester, or a member who may approve) and answers 404 otherwise; a handle of the wrong
 * shape is the shop's plain "page not found" without asking.
 */
export default async function AiApprovalPage({ params }: PageProps) {
    const { locale, shop, id } = await params;
    setRequestLocale(locale);
    if (!PLAN_ID_RE.test(id)) notFound();
    requireCapability(await shopCapabilities(locale, shop), "ai.connect");
    return (
        <ClientMessages namespaces={["ai.approvals", "ai.policy.budgets.metrics", "Reauth", "Roles"]}>
            <AiApprovalView id={id} />
        </ClientMessages>
    );
}
