import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";

import { HeroIcon } from "#/hero/hero-icon";
import { money } from "#/mocks/dashboard-format";
import { order1048Total } from "#/mocks/demo-shop";

import { storefrontString } from "./storefront-strings";

/**
 * The card's last frame (`done`): a sheet rising over the dimmed checkout with a green check,
 * «سفارش #۱۰۴۸ ثبت شد» (the hero's order, closing the loop), the paid ZarinPal chip, the total, the
 * storefront result page's next-step line and its «مشاهده سفارش» outline button. The sheet is
 * content-height, pinned to the card's bottom; its bottom padding is the card's 96px dissolve plus
 * air, so the fade lands on padding and never on content. This is the state reduced motion and
 * Save-Data show from the start.
 */
export function SuccessSheet({ title }: { title: string }) {
    const zarinpal = providerBrands.zarinpal;
    return (
        <div className="sf-sheet absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 rounded-t-3xl bg-card px-5 pt-7 pb-28 text-center shadow-mk-float">
            <span className="sf-check grid size-12 place-items-center rounded-full bg-success-subtle text-success">
                <HeroIcon name="check" className="size-6" strokeWidth={2.5} />
            </span>
            <p className="font-semibold text-[17px] text-foreground">{title}</p>
            <span className="flex items-center gap-1.5 rounded-full bg-success-subtle px-2.5 py-1 text-[12px] text-success">
                {/* oxlint-disable-next-line nextjs/no-img-element -- a bundled 14px brand logo inside an inert mock; next/image adds a loader for no gain */}
                <img src={logoUrl(zarinpal?.logo as LogoAsset)} alt="" width={10} height={14} className="h-3.5 w-auto" />
                {storefrontString("paymentStatus.paid")} · {zarinpal?.name.fa}
            </span>
            <div className="mt-2 flex w-full items-center justify-between border-border-subtle border-t pt-3 text-[13px]">
                <span className="text-muted-foreground">{storefrontString("bazaar/checkout:result.total")}</span>
                <span className="font-semibold text-foreground tabular-nums">{money(order1048Total)}</span>
            </div>
            <p className="w-full border-border-subtle border-t pt-3 text-start text-[13px] text-muted-foreground">
                {storefrontString("bazaar/checkout:result.nextPaid")}
            </p>
            <span className="grid h-11 w-full place-items-center rounded-xl border border-mk-shop-accent font-semibold text-[14px] text-mk-shop-accent">
                {storefrontString("result.viewOrder")}
            </span>
        </div>
    );
}
