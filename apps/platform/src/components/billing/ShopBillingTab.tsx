"use client";

import { SubscriptionCard } from "#/components/billing/SubscriptionCard";
import type { TenantDetail } from "#/lib/types";

/** Shop detail → Billing tab: the subscription card (invoices and payments join it in M4). */
export function ShopBillingTab({ shop }: { shop: TenantDetail }) {
    return (
        <div className="flex flex-col gap-5">
            <SubscriptionCard tenantId={shop.id} shopArchived={shop.status === "archived"} />
        </div>
    );
}
