"use client";

import { FillPage } from "@calibra/panel-kit";
import { useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { InvoicesTab } from "#/components/billing/InvoicesTab";
import { PaymentsTab } from "#/components/billing/PaymentsTab";
import { SubscriptionsTab } from "#/components/billing/SubscriptionsTab";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { TabStrip } from "#/components/TabStrip";

export const BILLING_TABS = ["invoices", "payments", "subscriptions"] as const;

/**
 * Billing hub (`/billing?tab=`). Each tab owns its own URL-synced filters (prefixed so they never
 * collide) and its own list query.
 */
export function BillingView() {
    const t = useTranslations("Billing");
    const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(BILLING_TABS).withDefault(BILLING_TABS[0]));
    return (
        /** The fade-in wrapper sits between `<main>` and the list page, so it passes the fill height on (`fill-host:`). */
        <Reveal className="fill-host:flex fill-host:min-h-0 fill-host:flex-1 fill-host:flex-col">
            <FillPage className="gap-5">
                <PageHeader title={t("title")} description={t("subtitle")} />
                <TabStrip
                    label={t("title")}
                    value={tab}
                    onChange={(key) => void setTab(key === BILLING_TABS[0] ? null : key)}
                    items={BILLING_TABS.map((key) => ({ key, label: t(`tab_${key}`) }))}
                />
                {tab === "invoices" ? <InvoicesTab /> : null}
                {tab === "payments" ? <PaymentsTab /> : null}
                {tab === "subscriptions" ? <SubscriptionsTab /> : null}
            </FillPage>
        </Reveal>
    );
}
