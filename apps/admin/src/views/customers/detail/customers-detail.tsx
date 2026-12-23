"use client";

import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleValue } from "@raayti/shared/tab";
import { useTranslations } from "next-intl";

import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { RemoveSamplesButton } from "#/components/samples/sample-notice";
import { Button } from "#/components/ui/button";
import { Plus } from "#/icons";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { useCustomer } from "#/lib/queries/customers";
import { routes } from "#/lib/routes";
import type { AdminCustomer } from "#/lib/types";

import { CustomerActivityCard } from "./activity-card";
import { CustomerAddressesCard } from "./addresses-card";
import { ContactCard } from "./contact-card";
import { CustomerActions, useCustomerHeader } from "./customer-actions";
import { CustomerDetailsCard } from "./details-card";
import { CustomerInvoicesCard } from "./invoices-card";
import { CustomerStats } from "./lifetime-stats-card";
import { MarketingPrefsCard } from "./marketing-prefs-card";
import { CustomerOrdersCard } from "./orders-card";
import { TagsCard } from "./tags-card";

interface CustomersDetailProps {
    initialCustomerId: number;
    locale: Locale;
}

/**
 * `/customers/[id]` (`docs/detail-pages.md` §4.B): archetype A, a read record. Resolves which record
 * to show (the route skeleton while it loads, not-found, load error), then {@link CustomerRecord}.
 */
export function CustomersDetailClient({ initialCustomerId, locale }: CustomersDetailProps) {
    const t = useTranslations("Customers.detail");
    const validId = Number.isInteger(initialCustomerId) && initialCustomerId > 0;
    const { data: customer, isPending, error, refetch, isRefetching } = useCustomer(validId ? initialCustomerId : null);

    if (validId && isPending) return <RecordPageSkeleton archetype="split" stats mainCards={3} asideCards={3} />;
    if (customer !== undefined && customer !== null) return <CustomerRecord customer={customer} locale={locale} />;

    const notFound = !validId || customer === null || proxyErrorStatus(error) === 404;
    return (
        <RecordPage
            archetype="single"
            header={{
                title: t("resource"),
                back: { href: routes.customers.list.generate(), label: t("backToCustomers") },
                sticky: false,
            }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.customers.list.generate()}
                        backLabel={t("backToCustomers")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void refetch()} isRetrying={isRefetching} />
                )
            }
        />
    );
}

/**
 * One customer, read-first (§4.B): the header carries who they are and the one next task
 * («سفارش جدید»); rare and destructive account actions live in the overflow. The main column reads
 * top-down as "how valuable · what they bought · where they live · what happened"; the aside holds
 * how to reach them, tags, marketing consent and the record's facts.
 */
function CustomerRecord({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail");
    const header = useCustomerHeader(customer, locale);
    const tSamples = useTranslations("Samples");
    const router = useRouter();
    /** A name only: a tab is seen over a shoulder and kept in the history, so never a phone or an email. */
    const name = [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim();
    useTabTitle(name === "" ? null : titleValue(name, locale));

    return (
        <CustomerActions customer={customer}>
            {(actions) => (
                <RecordPage
                    archetype="split"
                    header={{
                        ...header,
                        back: { href: routes.customers.list.generate(), label: t("backToCustomers") },
                        overflow: actions.overflow,
                        actions: actions.outline,
                        primaryAction: (
                            <Button
                                variant="primary"
                                size="sm"
                                render={
                                    <Link href={routes.orders.create.generate(undefined, { customer: customer.id }) as never} />
                                }
                            >
                                <Plus aria-hidden="true" />
                                {t("newOrder")}
                            </Button>
                        ),
                    }}
                    banner={
                        customer.isSample === true ? (
                            <RecordBanner
                                tone="neutral"
                                action={
                                    <RemoveSamplesButton
                                        onRemoved={() => router.push(routes.customers.list.generate() as never)}
                                    />
                                }
                            >
                                {tSamples("customer")}
                            </RecordBanner>
                        ) : undefined
                    }
                    lead={<ContactCard customer={customer} locale={locale} />}
                    main={
                        <>
                            <CustomerStats customer={customer} locale={locale} />
                            <CustomerOrdersCard customer={customer} locale={locale} />
                            <CustomerInvoicesCard customer={customer} locale={locale} />
                            <CustomerAddressesCard customer={customer} locale={locale} />
                        </>
                    }
                    aside={
                        <>
                            <RecordCard title={t("tags")}>
                                <TagsCard customer={customer} />
                            </RecordCard>
                            <RecordCard title={t("marketing")} description={t("marketingHint")}>
                                <MarketingPrefsCard customerId={customer.id} locale={locale} t={(key) => t(key as never)} />
                            </RecordCard>
                            <CustomerDetailsCard customer={customer} locale={locale} />
                        </>
                    }
                    activity={<CustomerActivityCard customer={customer} locale={locale} />}
                >
                    {actions.dialogs}
                </RecordPage>
            )}
        </CustomerActions>
    );
}
