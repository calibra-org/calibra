import { toPersianDigits } from "@raayti/shared/digits";
import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";
import type { CSSProperties } from "react";

import { HeroIcon } from "#/hero/hero-icon";
import { money, num } from "#/mocks/dashboard-format";
import { order1048Total, order1048Units } from "#/mocks/demo-shop";

import { DM_OTP, DM_PHONE } from "./beats";
import { storefrontString } from "./storefront-strings";

const STEPS = ["bazaar/checkout:stepCart", "bazaar/checkout:stepDelivery", "bazaar/checkout:stepPayment"] as const;

/**
 * The storefront's checkout at its payment step, trimmed to the card: the title and the three-step
 * progress (every bar filled, the current step's label in ink), the phone verification (the number, then the six code cells that fill at `otp` and turn
 * green at `verified`), the order total with free shipping, ZarinPal selected, and «پرداخت با
 * زرین‌پال», which presses at `pay`. It slides in from the inline end at `checkout`.
 */
export function CheckoutScreen() {
    const zarinpal = providerBrands.zarinpal;
    return (
        <div className="sf-checkout absolute inset-0 flex flex-col gap-3.5 p-4">
            <div className="flex items-center gap-2">
                <HeroIcon name="chevronStart" className="size-4 text-faint" />
                <p className="font-semibold text-[15px] text-foreground">{storefrontString("checkout.title")}</p>
            </div>
            <ol className="grid grid-cols-3 gap-1.5 text-[11px] text-faint">
                {STEPS.map((key, index) => (
                    <li key={key} className="flex flex-col gap-1.5">
                        <span className="h-1 rounded-full bg-mk-shop-accent" />
                        <span className={index === STEPS.length - 1 ? "font-semibold text-foreground" : undefined}>
                            {storefrontString(key)}
                        </span>
                    </li>
                ))}
            </ol>
            <div className="flex flex-col gap-2.5 rounded-xl border border-border p-3">
                <p className="font-semibold text-[13px] text-foreground">{storefrontString("checkout.verify.title")}</p>
                <div className="flex h-10 items-center justify-between rounded-lg bg-field px-3 text-[13px]">
                    <span className="text-faint">{storefrontString("checkout.verify.phoneLabel")}</span>
                    <span className="flex items-center gap-1.5 text-foreground">
                        <bdi dir="ltr" className="tabular-nums">
                            {toPersianDigits(DM_PHONE)}
                        </bdi>
                        <HeroIcon name="circleCheck" className="sf-verified size-4 text-success" />
                    </span>
                </div>
                <span className="text-[12px] text-faint">{storefrontString("checkout.verify.codeLabel")}</span>
                <div dir="ltr" className="grid grid-cols-6 gap-1.5">
                    {[...DM_OTP].map((digit, index) => (
                        <span
                            key={index}
                            style={{ "--i": index } as CSSProperties}
                            className="sf-otp grid h-10 place-items-center rounded-lg border border-border bg-card font-semibold text-[16px] text-foreground tabular-nums"
                        >
                            <span className="sf-otp-digit">{toPersianDigits(digit)}</span>
                        </span>
                    ))}
                </div>
            </div>
            <div className="flex flex-col gap-2 rounded-xl border border-border p-3 text-[13px]">
                <div className="flex items-center justify-between text-muted-foreground">
                    <span>{storefrontString("bazaar/cart:itemsPrice", { formatted: num(order1048Units) })}</span>
                    <span className="tabular-nums">{money(order1048Total)}</span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                    <span>{storefrontString("cart.shipping")}</span>
                    <span className="text-success">{storefrontString("cart.free")}</span>
                </div>
                <div className="flex items-center justify-between border-border-subtle border-t pt-2 font-semibold text-foreground">
                    <span>{storefrontString("bazaar/checkout:payable")}</span>
                    <span className="tabular-nums">{money(order1048Total)}</span>
                </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-xl border border-mk-shop-accent bg-mk-shop-accent/5 p-3">
                <span className="grid size-4 shrink-0 place-items-center rounded-full border-[5px] border-mk-shop-accent" />
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-card ring-1 ring-border">
                    {/* oxlint-disable-next-line nextjs/no-img-element -- a bundled brand logo in a fixed tile, as the storefront draws it; next/image adds a loader for no gain */}
                    <img src={logoUrl(zarinpal?.logo as LogoAsset)} alt="" width={16} height={22} className="h-5 w-auto" />
                </span>
                <span className="flex flex-col">
                    <span className="font-semibold text-[13px] text-foreground">{zarinpal?.name.fa}</span>
                    <span className="text-[11px] text-faint">{storefrontString("bazaar/checkout:gatewayHint")}</span>
                </span>
            </div>
            <span className="sf-pay relative grid h-12 shrink-0 place-items-center overflow-clip rounded-xl bg-mk-shop-accent font-semibold text-[14px] text-mk-shop-accent-foreground">
                <span className="sf-spinner absolute start-4 size-4 rounded-full border-2 border-mk-shop-accent-foreground/40 border-t-mk-shop-accent-foreground" />
                <span>
                    {storefrontString("result.retryWith")} {zarinpal?.name.fa}
                </span>
                <span className="sf-ripple" />
            </span>
        </div>
    );
}
