import { HeroIcon } from "#/hero/hero-icon";
import { money, num } from "#/mocks/dashboard-format";
import { customers, order1048, productArt } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

import { storefrontString } from "./storefront-strings";

/** The line the customer adds on the product page: two bags of the Ethiopian coffee. */
export const COFFEE_LINE = order1048.lines[0];

/**
 * The storefront's product page, trimmed to what the card has room for: the photo (the owner's R1-a
 * coffee bag once delivered, a neutral placeholder until then), the name, price and stock, the
 * quantity stepper and «افزودن به سبد», then the delivery and secure-payment rows, which sit in the
 * card's bottom dissolve. At `tap` the button presses and ripples; at `cart` its label confirms.
 */
export function ProductScreen() {
    const art = productArt[COFFEE_LINE.product.key];
    return (
        <div className="sf-product absolute inset-0 flex flex-col gap-4 p-4">
            <div className="grid aspect-[4/3] shrink-0 place-items-center overflow-clip rounded-xl bg-muted">
                {art === null ? (
                    <HeroIcon name="package" className="size-10 text-disabled" strokeWidth={1.25} />
                ) : (
                    // oxlint-disable-next-line nextjs/no-img-element -- a decorative photo inside an inert mock; next/image's loader adds bytes for no visible gain
                    <img
                        src={art}
                        alt=""
                        width={328}
                        height={246}
                        loading="lazy"
                        decoding="async"
                        className="size-full object-cover"
                    />
                )}
            </div>
            <div className="flex flex-col gap-1.5">
                <p className="font-semibold text-[17px] text-foreground leading-7">
                    <IsolatedText text={COFFEE_LINE.product.name} />
                </p>
                <div className="flex items-center justify-between">
                    <span className="font-semibold text-[17px] text-foreground tabular-nums">
                        {money(COFFEE_LINE.product.price)}
                    </span>
                    <span className="flex items-center gap-1 text-[12px] text-success">
                        <HeroIcon name="check" className="size-3.5" />
                        {storefrontString("product.inStock")}
                    </span>
                </div>
            </div>
            <div className="flex items-center gap-3">
                <span className="flex h-12 shrink-0 items-center gap-3 rounded-xl border border-border px-3 text-foreground">
                    <HeroIcon name="plus" className="size-4" />
                    <span className="w-3 text-center font-semibold text-[15px] tabular-nums">{num(COFFEE_LINE.quantity)}</span>
                    <HeroIcon name="minus" className="size-4 text-faint" />
                </span>
                <span className="sf-add relative grid h-12 flex-1 place-items-center overflow-clip rounded-xl bg-mk-shop-accent font-semibold text-[14px] text-on-swatch">
                    <span className="sf-add-idle col-start-1 row-start-1">{storefrontString("product.addToCart")}</span>
                    <span className="sf-add-done col-start-1 row-start-1 flex items-center gap-1.5">
                        <HeroIcon name="check" className="size-4" />
                        {storefrontString("product.added")}
                    </span>
                    <span className="sf-ripple" />
                </span>
            </div>
            <ul className="flex flex-col divide-y divide-border-subtle rounded-xl border border-border-subtle text-[13px] text-muted-foreground">
                <li className="flex items-center gap-2.5 px-3 py-3">
                    <HeroIcon name="truck" className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
                    {storefrontString("delivery.pdpFree", { place: customers.sara.city })}
                </li>
                <li className="flex items-center gap-2.5 px-3 py-3">
                    <HeroIcon name="shieldCheck" className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
                    {storefrontString("home.perkSecure")}
                </li>
            </ul>
        </div>
    );
}
