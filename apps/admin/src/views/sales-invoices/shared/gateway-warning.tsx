"use client";

import { useTranslations } from "next-intl";

import { NextStepCallout } from "#/components/record/next-step";
import { Button } from "#/components/ui/button";
import { Link } from "#/lib/i18n/navigation";
import type { SalesInvoice } from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";

/** An online payment is the only way to pay a document, so a shop with no live gateway hears it before it sends one. */
export function InvoiceGatewayWarning({ invoice }: { invoice: Pick<SalesInvoice, "warnings"> }) {
    const t = useTranslations("SalesInvoices.gateway");
    const canManage = useCan("payments.manage");
    if (!invoice.warnings.some((warning) => warning.code === "no_gateway")) return null;
    return (
        <NextStepCallout
            tone="warning"
            title={t("title")}
            body={t("body")}
            action={
                canManage ? (
                    <Button variant="secondary" size="sm" render={<Link href={routes.payments.list.generate() as never} />}>
                        {t("action")}
                    </Button>
                ) : undefined
            }
        />
    );
}
