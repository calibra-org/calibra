import { LogIn, MapPin, ShieldCheck, Truck } from "lucide-react";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { BAR_TOTAL } from "../cart/frame";
import { AmountSkeleton, SummaryRowsSkeleton } from "../cart/skeleton-parts";
import { Button } from "../ui/button";
import { LabelSkeleton, Skeleton, SkeletonText } from "../ui/feedback";
import { ChevronForward, Container, StickyActionBar } from "../ui/layout";

import { AddressFormSkeleton } from "./address-form-skeleton";
import { CheckoutProgress } from "./checkout-progress";
import {
    CHECKOUT_COLUMNS,
    CHECKOUT_PAGE,
    CHECKOUT_STEPS,
    CHOSEN_ADDRESS,
    CHOSEN_ADDRESS_TITLE,
    ITEM_COUNT,
    ITEM_THUMB,
    ITEM_THUMBS,
    NEW_ADDRESS,
    ORDER_CARD,
    ORDER_EDIT,
    ORDER_HEAD,
    ORDER_TERMS,
    ORDER_TITLE,
    RATES_NOTE,
    RATES_TITLE,
    SECTION_LINK,
    SIGN_IN_LINK,
    SIGN_IN_ROW,
    SIGNED_IN_AS,
} from "./frame";
import { RatesSkeleton } from "./rates-skeleton";
import { CheckoutSection } from "./section";

/**
 * `/checkout` while it loads: the delivery step with everything already known (the progress line, the
 * titles, the empty address form, the summary's rows). A browser whose shopper was signed in last time
 * (`<html data-shopper>`) sees the saved address and the delivery methods instead of the guest's form.
 */
export function CheckoutSkeleton() {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const tc = useTranslations("bazaar.common");
    return (
        <div aria-busy="true">
            <output className="sr-only">{tc("loading")}</output>
            <Container className={CHECKOUT_PAGE}>
                <CheckoutProgress step="delivery" />
                <div className={CHECKOUT_COLUMNS}>
                    <div className={`${CHECKOUT_STEPS} pb-4`}>
                        <div className="space-y-4 in-data-shopper:hidden">
                            <SignInRow />
                            <CheckoutSection title={t("address")} icon={MapPin}>
                                <AddressFormSkeleton />
                            </CheckoutSection>
                        </div>
                        <CheckoutSection
                            className="hidden in-data-shopper:block"
                            title={t("address")}
                            icon={MapPin}
                            aside={
                                <span className={SECTION_LINK}>
                                    {t("changeAddress")}
                                    <ChevronForward className="size-3.5" />
                                </span>
                            }
                        >
                            <div className={CHOSEN_ADDRESS}>
                                <p className={CHOSEN_ADDRESS_TITLE}>{t("shipToSelected")}</p>
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        <Skeleton shape="circle" className="size-4.5 shrink-0" />
                                        <SkeletonText className="w-16 text-body" />
                                    </div>
                                    <SkeletonText className="text-body leading-7" widths={["w-64"]} />
                                    <SkeletonText className="text-body-sm" widths={["w-52"]} />
                                </div>
                            </div>
                            <SkeletonText className={SIGNED_IN_AS} widths={["w-36"]} />
                            <p className={NEW_ADDRESS}>+ {tb("newAddress")}</p>
                        </CheckoutSection>
                        <CheckoutSection
                            title={tb("shipment")}
                            icon={Truck}
                            aside={
                                <span className={ITEM_COUNT}>
                                    <LabelSkeleton>{tb("itemCount", { formatted: "2" })}</LabelSkeleton>
                                </span>
                            }
                        >
                            <div aria-hidden="true" className={ITEM_THUMBS}>
                                <span className={ITEM_THUMB}>
                                    <Skeleton className="size-full rounded-card" />
                                </span>
                                <span className={ITEM_THUMB}>
                                    <Skeleton className="size-full rounded-card" />
                                </span>
                            </div>
                            <p className={RATES_TITLE}>{t("shipping")}</p>
                            <p className={`${RATES_NOTE} in-data-shopper:hidden`}>{t("shippingNeedsAddress")}</p>
                            <div className="hidden in-data-shopper:block">
                                <RatesSkeleton />
                            </div>
                        </CheckoutSection>
                    </div>
                    <SummarySkeleton />
                </div>
            </Container>
        </div>
    );
}

/** The guest's "sign in" line; its wording depends on the shop's settings, so only the words are open. */
function SignInRow() {
    const t = useTranslations("checkout");
    return (
        <div className={SIGN_IN_ROW}>
            <LogIn aria-hidden="true" className="size-5 shrink-0 text-accent-ink" />
            <div className="min-w-0 flex-1">
                <SkeletonText className="text-body-sm sm:hidden" lines={2} />
                <SkeletonText className="hidden text-body-sm sm:block" widths={["w-3/5"]} />
            </div>
            <ShopLink
                href={routes.login.generate(undefined, { next: routes.checkout.start.generate() })}
                className={SIGN_IN_LINK}
            >
                {t("signInToTrack")}
            </ShopLink>
        </div>
    );
}

function SummarySkeleton() {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const tr = useTranslations("bazaar.cart");
    const tk = useTranslations("cart");
    const tc = useTranslations("common");
    return (
        <>
            <div className="space-y-3">
                <div className={ORDER_CARD}>
                    <div className={ORDER_HEAD}>
                        <p className={ORDER_TITLE}>{t("yourOrder")}</p>
                        <ShopLink href={routes.cart.generate()} className={ORDER_EDIT}>
                            {tc("edit")}
                        </ShopLink>
                    </div>
                    <SummaryRowsSkeleton
                        itemsLabel={<LabelSkeleton>{tr("itemsPrice", { count: 2, formatted: "2" })}</LabelSkeleton>}
                        shippingLabel={tk("shipping")}
                        shippingNote={tb("shippingPending")}
                        totalLabel={tr("payable")}
                    />
                    <div inert className="hidden lg:block">
                        <Button block size="lg">
                            {tb("continueToPayment")}
                        </Button>
                    </div>
                    <p className={ORDER_TERMS}>
                        <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
                        {t("terms")}
                    </p>
                </div>
            </div>
            <StickyActionBar>
                <div inert className="flex-1">
                    <Button block size="lg">
                        {tb("continueToPayment")}
                    </Button>
                </div>
                <div className={BAR_TOTAL}>
                    <span className="text-caption text-muted-foreground">{tb("payable")}</span>
                    <AmountSkeleton size="lg" className="w-32" />
                </div>
            </StickyActionBar>
        </>
    );
}
