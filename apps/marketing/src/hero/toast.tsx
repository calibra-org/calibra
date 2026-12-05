import { cn } from "#/lib/cn";
import { money, orderNo } from "#/mocks/dashboard-format";
import { incomingOrder, toast } from "#/mocks/demo-shop";

import { buttonClass } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/**
 * The new-order toast (S1 → S3b), the admin's toast card (`packages/panel-kit/src/toast`): 320px,
 * `rounded-lg` popover paper with a hairline and `shadow-popover`, a tone icon, the title over its
 * description, the close button at the end. It appears at the main view's top-end corner, where the
 * eye already is, rather than the admin's bottom corner, which the frame's dissolve would hide. In the
 * cropped band (768–1295) `stage.css` measures that corner from the crop line, not the app's edge.
 */
export function NewOrderToast() {
    return (
        <div
            data-beat="s1-s3b"
            data-toast-open=""
            className="hx-toast absolute cursor-pointer end-4 top-16 z-30 w-80 rounded-lg max-md:inset-x-3 max-md:w-auto border border-border bg-popover p-3 text-popover-foreground shadow-popover"
        >
            <div className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3">
                <span className="flex shrink-0 self-start pt-px">
                    <HeroIcon name="shoppingBag" className="size-4 text-info" />
                </span>
                <div className="flex min-w-0 flex-col">
                    <span className="font-medium text-foreground text-ui">
                        {toast.title} {orderNo(incomingOrder.number)}
                    </span>
                    <span className="mt-0.5 text-muted-foreground text-ui">
                        {incomingOrder.customer.name} · {money(incomingOrder.total)}
                    </span>
                </div>
                <span
                    data-toast-close=""
                    className={cn(buttonClass("ghost", "icon-sm"), "-m-1 size-6 cursor-pointer text-faint")}
                >
                    <HeroIcon name="x" className="size-4" />
                </span>
            </div>
        </div>
    );
}
