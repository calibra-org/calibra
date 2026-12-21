import { LiveHole } from "#/lib/live-hole";
import { loadSalesInvoice, type SalesInvoiceSearch } from "#/lib/page-models/sales-invoice";

import { SalesInvoice } from "../sales-invoice/sales-invoice";
import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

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

const BLOCK = "-mx-4 border-b-8 border-band px-4 pb-5 lg:mx-0 lg:rounded-tile lg:border lg:border-divider lg:p-5";

/** The page's geometry while the document loads: header, rows and, beside them, the totals and the gateway. */
function SalesInvoiceSkeleton() {
    return (
        <Container className="space-y-4 py-4 pb-32 lg:space-y-6 lg:py-8">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-x-6" aria-busy="true">
                <div className="min-w-0 space-y-4">
                    <div className={BLOCK}>
                        <div className="flex items-start gap-3">
                            <Skeleton className="size-11 shrink-0" />
                            <div className="flex-1 space-y-2 py-1">
                                <Skeleton shape="line" className="w-24" />
                                <Skeleton className="h-6 w-48 max-w-full" />
                            </div>
                            <Skeleton shape="line" className="h-6 w-24" />
                        </div>
                        <Skeleton shape="line" className="mt-6 w-64 max-w-full" />
                    </div>
                    <div className={BLOCK}>
                        <Skeleton className="mb-5 h-6 w-20" />
                        <div className="space-y-5">
                            {[0, 1, 2].map((row) => (
                                <div key={row} className="space-y-2.5">
                                    <Skeleton shape="line" className="h-4 w-3/5" />
                                    <Skeleton shape="line" className="w-full" />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="space-y-4">
                    <div className={BLOCK}>
                        <Skeleton className="mb-5 h-6 w-28" />
                        <div className="space-y-4">
                            {[0, 1, 2].map((row) => (
                                <Skeleton key={row} shape="line" className="h-4 w-full" />
                            ))}
                        </div>
                    </div>
                    <div className={BLOCK}>
                        <Skeleton className="mb-5 h-6 w-28" />
                        <Skeleton className="h-10 w-full" />
                    </div>
                </div>
            </div>
        </Container>
    );
}
