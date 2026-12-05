import { HeroIcon } from "#/hero/hero-icon";
import { num } from "#/mocks/dashboard-format";
import { order1048Units, shop } from "#/mocks/demo-shop";

import { CheckoutScreen } from "./checkout-screen";
import { COFFEE_LINE, ProductScreen } from "./product-screen";
import { SuccessSheet } from "./success-sheet";

/**
 * The DM section's visual (PLAN §3.1 row 4): «دانه و دم» as a customer sees it on a phone, a 360-wide
 * storefront card with no device hardware, in the shop's own amber (`--mk-shop-accent`, "your brand,
 * not ours"), never violet. Two screens share the card under one shop header: the product page and
 * checkout, then a success sheet. Its script (`beats.ts`) runs through `ShotStage`, which owns the
 * card's frame, dissolve and lit corner; every state lives in `storefront-card.css`, read from the
 * stage's `data-seen`.
 *
 * Server markup, decorative (the stage is `aria-hidden` and `inert`); `DmSection` says in words what
 * it shows.
 */
export function StorefrontCard({ orderPlaced }: { orderPlaced: string }) {
    return (
        <div className="sf" data-sf="">
            <header className="flex h-14 shrink-0 items-center justify-between border-border-subtle border-b px-4">
                <span className="flex items-center gap-2">
                    <span className="grid size-7 place-items-center rounded-lg bg-mk-shop-accent font-semibold text-[13px] text-mk-shop-accent-foreground">
                        {shop.name.slice(0, 1)}
                    </span>
                    <span className="font-semibold text-[15px] text-foreground">{shop.name}</span>
                </span>
                <span className="relative grid size-9 place-items-center rounded-full text-foreground">
                    <HeroIcon name="shoppingBag" className="size-5" strokeWidth={1.75} />
                    <span className="sf-badge absolute -end-0.5 -top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-mk-shop-accent px-1 font-semibold text-[11px] text-mk-shop-accent-foreground tabular-nums leading-none">
                        <span className="sf-badge-before col-start-1 row-start-1">
                            {num(order1048Units - COFFEE_LINE.quantity)}
                        </span>
                        <span className="sf-badge-after col-start-1 row-start-1">{num(order1048Units)}</span>
                    </span>
                </span>
            </header>
            <div className="relative min-h-0 flex-1">
                <ProductScreen />
                <CheckoutScreen />
                <div className="sf-scrim absolute inset-0 bg-overlay" />
                <SuccessSheet title={orderPlaced} />
            </div>
        </div>
    );
}
