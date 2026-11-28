"use client";

import { useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { InvoicesTab } from "#/components/billing/InvoicesTab";
import { PaymentsTab } from "#/components/billing/PaymentsTab";
import { SubscriptionsTab } from "#/components/billing/SubscriptionsTab";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { cn } from "#/lib/utils";

export const BILLING_TABS = ["invoices", "payments", "subscriptions"] as const;

/**
 * Billing hub (`/billing?tab=`). Each tab owns its own URL-synced filters (prefixed so they never
 * collide) and its own list query.
 */
export function BillingView() {
    const t = useTranslations("Billing");
    const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(BILLING_TABS).withDefault(BILLING_TABS[0]));
    return (
        <Reveal>
            <PageHeader title={t("title")} description={t("subtitle")} />
            <div className="mb-5 flex gap-1 overflow-x-auto border-border border-b" role="tablist" aria-label={t("title")}>
                {BILLING_TABS.map((key) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => void setTab(key === BILLING_TABS[0] ? null : key)}
                        className={cn(
                            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
                            tab === key
                                ? "border-primary font-medium text-foreground"
                                : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {t(`tab_${key}`)}
                    </button>
                ))}
            </div>
            {tab === "invoices" ? <InvoicesTab /> : null}
            {tab === "payments" ? <PaymentsTab /> : null}
            {tab === "subscriptions" ? <SubscriptionsTab /> : null}
        </Reveal>
    );
}
