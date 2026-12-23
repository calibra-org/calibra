import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PlanSettings } from "#/views/settings/plan/plan-settings";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("plan");

/** Settings → Plan and usage: the plan's limits and what the shop uses of them (every member). */
export default async function PlanSettingsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "billing.view");
    return (
        <ClientMessages namespaces={["PlanUsage"]}>
            <PlanSettings />
        </ClientMessages>
    );
}
