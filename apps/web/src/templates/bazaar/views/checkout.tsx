import type { CheckoutModel } from "#/lib/page-models/checkout";

import type { CheckoutStepKey } from "../checkout/checkout-progress";
import { CheckoutView } from "../checkout/checkout-view";
import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

/** `/checkout`: the two-step checkout island, fed by the shared checkout page model. */
export function CheckoutPageView({ model, initialStep }: { model: CheckoutModel; initialStep: CheckoutStepKey }) {
    return (
        <CheckoutView
            initialCart={model.cart}
            regions={model.regions}
            methods={model.methods}
            addresses={model.addresses}
            owner={model.owner}
            signedInAs={model.signedInAs}
            preferredAddressId={model.preferredAddressId}
            guestDestination={model.guestDestination}
            initialStep={initialStep}
            guestAutoAccount={model.guestAutoAccount}
            devInboxUrl={model.devInboxUrl}
        />
    );
}

/** Checkout's loading state: the progress line, the address and shipment sections, and the summary card. */
export function CheckoutSkeleton() {
    return (
        <div aria-busy="true">
            <Container className="pb-40 lg:pb-12">
                <div className="mx-auto flex max-w-xl justify-between py-4">
                    {[0, 1, 2].map((stop) => (
                        <span key={stop} className="flex flex-1 flex-col items-center gap-1.5">
                            <Skeleton shape="circle" className="size-8" />
                            <Skeleton shape="line" className="w-16" />
                        </span>
                    ))}
                </div>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
                    <div className="space-y-4">
                        <div className="space-y-3 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                            <Skeleton shape="line" className="h-4 w-32" />
                            <Skeleton className="h-28 w-full rounded-tile" />
                        </div>
                        <div className="space-y-3 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                            <Skeleton shape="line" className="h-4 w-24" />
                            <div className="flex gap-2">
                                {[0, 1, 2].map((thumb) => (
                                    <Skeleton key={thumb} className="size-18" />
                                ))}
                            </div>
                            <Skeleton className="h-13 w-full" />
                            <Skeleton className="h-13 w-full" />
                        </div>
                    </div>
                    <div className="hidden space-y-3 rounded-tile border border-divider p-5 lg:block">
                        <Skeleton shape="line" className="h-4 w-28" />
                        <Skeleton shape="line" className="w-full" />
                        <Skeleton shape="line" className="w-full" />
                        <Skeleton className="h-12 w-full" />
                    </div>
                </div>
            </Container>
        </div>
    );
}
