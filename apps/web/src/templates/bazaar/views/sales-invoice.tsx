import { FileText, Package, Receipt, Store, UserRound, Wallet } from "lucide-react";
import { useTranslations } from "next-intl";

import { LiveHole } from "#/lib/live-hole";
import { loadSalesInvoice, type SalesInvoiceSearch } from "#/lib/page-models/sales-invoice";

import { AmountSkeleton } from "../cart/skeleton-parts";
import { CheckoutSection } from "../checkout/section";
import { SalesInvoice } from "../sales-invoice/sales-invoice";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { Container, StickyActionBar } from "../ui/layout";

/**
 * The payable link's page (docs/invoices.md §7): the cached focus frame with everything about the
 * document in one live hole, because the token itself is request data and must never reach a shell.
 */
export function SalesInvoiceView({ searchParams }: { searchParams: SalesInvoiceSearch }) {
    return (
        <LiveHole fallback={<SalesInvoiceSkeleton />}>
            <SalesInvoiceHole searchParams={searchParams} />
        </LiveHole>
    );
}

async function SalesInvoiceHole({ searchParams }: { searchParams: SalesInvoiceSearch }) {
    return <SalesInvoice {...await loadSalesInvoice(searchParams)} />;
}

/** One "label: value" line of the document. */
function FactSkeleton({ label, width }: { label: string; width: string }) {
    return (
        <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}:</dt>
            <dd>
                <SkeletonText className={width} />
            </dd>
        </div>
    );
}

/**
 * The document while it loads, in its own sections: a paper that is open for payment, with two rows, tax
 * and one gateway. The titles and labels are real; the numbers, names and amounts are open.
 */
function SalesInvoiceSkeleton() {
    const t = useTranslations("salesInvoice");
    const tc = useTranslations("bazaar.common");
    const head = "px-2 pb-2 text-start font-medium first:ps-0 last:pe-0 last:text-end";
    const cell = "px-2 py-3 align-top first:ps-0 last:pe-0";
    const pay = <Skeleton className="h-12 w-full rounded-control" />;
    return (
        <Container className="space-y-4 py-4 pb-32 lg:space-y-6 lg:py-8">
            <output className="sr-only">{tc("loading")}</output>
            <div aria-busy="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-x-6">
                <div className="min-w-0 space-y-4">
                    <div className="-mx-4 border-b-8 border-band px-4 pb-5 lg:mx-0 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                        <div className="flex items-start gap-3">
                            <span
                                aria-hidden="true"
                                className="grid size-11 shrink-0 place-items-center rounded-card bg-accent-soft text-accent-ink"
                            >
                                <FileText className="size-5.5" strokeWidth={1.8} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <SkeletonText className="text-body-sm" widths={["w-24"]} />
                                <SkeletonText className="text-title" widths={["w-44"]} />
                            </div>
                            <Skeleton className="h-6 w-24 rounded-pill" />
                        </div>
                        <dl className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-body-sm">
                            <FactSkeleton label={t("issuedAt")} width="w-18" />
                            <FactSkeleton label={t("validUntil")} width="w-28" />
                            <div className="flex h-7 items-center gap-2">
                                <dt className="text-muted-foreground">{t("timeLeft")}:</dt>
                                <dd>
                                    <Skeleton className="h-6 w-24" />
                                </dd>
                            </div>
                        </dl>
                    </div>
                    <CheckoutSection title={t("items")} icon={Package}>
                        <div aria-hidden="true" className="divide-y divide-divider md:hidden">
                            {[0, 1].map((line) => (
                                <div key={line} className="space-y-2 py-3 first:pt-0 last:pb-0">
                                    <SkeletonText widths={["w-3/5"]} />
                                    <div className="flex items-baseline justify-between gap-3 text-body-sm">
                                        <SkeletonText className="w-28" />
                                        <AmountSkeleton className="w-20 text-body" />
                                    </div>
                                </div>
                            ))}
                        </div>
                        <table className="hidden w-full text-body-sm md:table">
                            <thead className="border-b border-divider text-muted-foreground">
                                <tr>
                                    {[t("item"), t("quantity"), t("unitPrice"), t("net")].map((label) => (
                                        <th key={label} scope="col" className={head}>
                                            {label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody aria-hidden="true" className="divide-y divide-divider">
                                {[0, 1].map((line) => (
                                    <tr key={line}>
                                        <td className={`${cell} w-full text-body`}>
                                            <SkeletonText widths={["w-1/2"]} />
                                        </td>
                                        <td className={cell}>
                                            <SkeletonText className="w-10" />
                                        </td>
                                        <td className={cell}>
                                            <SkeletonText className="w-24" />
                                        </td>
                                        <td className={cell}>
                                            <SkeletonText className="w-24" />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </CheckoutSection>
                </div>

                <div className="min-w-0 space-y-4 lg:row-span-2 lg:self-start">
                    <CheckoutSection title={t("totals.title")} icon={Receipt}>
                        <dl className="space-y-2.5 text-body">
                            {[t("totals.subtotal"), t("totals.tax")].map((label) => (
                                <div key={label} className="flex items-baseline justify-between gap-4">
                                    <dt className="text-muted-foreground">{label}</dt>
                                    <dd>
                                        <AmountSkeleton />
                                    </dd>
                                </div>
                            ))}
                            <div className="flex items-baseline justify-between gap-4 border-t border-divider pt-3">
                                <dt className="font-bold text-foreground">{t("totals.payable")}</dt>
                                <dd>
                                    <AmountSkeleton size="md" className="w-28" />
                                </dd>
                            </div>
                        </dl>
                    </CheckoutSection>
                    <CheckoutSection title={t("payment")} icon={Wallet}>
                        <div className="flex items-center gap-3">
                            <Skeleton className="size-10 shrink-0 rounded-card" />
                            <div className="min-w-0 flex-1">
                                <SkeletonText className="text-body" widths={["w-24"]} />
                                <p className="text-body-sm text-muted-foreground">{t("gatewayHint")}</p>
                            </div>
                        </div>
                    </CheckoutSection>
                    <div className="space-y-2">
                        <div className="hidden lg:block">{pay}</div>
                        <Skeleton className="h-11 w-full rounded-control" />
                        <Skeleton className="h-11 w-full rounded-control" />
                    </div>
                </div>

                <div className="min-w-0 space-y-4">
                    <CheckoutSection title={t("buyer")} icon={UserRound}>
                        <dl className="grid gap-2 text-body sm:grid-cols-2">
                            <SkeletonText className="sm:col-span-2" widths={["w-32"]} />
                            <FactSkeleton label={t("phone")} width="w-24" />
                        </dl>
                    </CheckoutSection>
                    <CheckoutSection title={t("seller")} icon={Store} className="border-b-0 lg:border-b">
                        <dl className="grid gap-2 text-body sm:grid-cols-2">
                            <SkeletonText className="sm:col-span-2" widths={["w-32"]} />
                            <FactSkeleton label={t("sellerPhone")} width="w-24" />
                        </dl>
                    </CheckoutSection>
                </div>
            </div>
            <StickyActionBar>{pay}</StickyActionBar>
        </Container>
    );
}
