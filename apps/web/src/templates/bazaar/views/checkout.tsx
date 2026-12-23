import type { CheckoutModel } from "#/lib/page-models/checkout";

import type { CheckoutStepKey } from "../checkout/checkout-progress";
import { CheckoutView } from "../checkout/checkout-view";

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
