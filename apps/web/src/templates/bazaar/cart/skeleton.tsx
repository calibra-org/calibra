import { ChevronDown, Flame, History, LockKeyhole, ShieldCheck, ShoppingCart, TicketPercent, Truck } from "lucide-react";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";

import { POPULAR_LIMIT } from "#/lib/page-models/cart";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";

import { listingShape } from "../catalog/listing-shape";
import { ProductRailSkeleton } from "../product/skeletons";
import { ShellHide } from "../shell/shell-hide";
import { ButtonLink } from "../ui/button";
import { EmptyState, LabelSkeleton, Skeleton, SkeletonText } from "../ui/feedback";
import { Container, StickyActionBar } from "../ui/layout";
import { Tabs } from "../ui/tabs";

import { CartLinesMark } from "./count-hint-mark";
import {
    BAR_TOTAL,
    CART_COLUMNS,
    CART_EMPTY,
    CART_HEADING,
    CART_LINES,
    CART_LINES_COUNT,
    CART_LINES_HEAD,
    CART_PAGE,
    CART_PANEL,
    CART_RAILS,
    CART_TABS,
    COUPON_CARD,
    LINE_DETAILS,
    LINE_FOOT,
    LINE_IMAGE,
    LINE_ITEM,
    LINE_MEDIA,
    LINE_NAME,
    LINE_NOTE,
    LINE_ROW,
    SUMMARY_BAND,
    SUMMARY_CARD,
    SUMMARY_NOTE,
    SUMMARY_NOTE_ICON,
    TRUST_LINE,
} from "./frame";
import { AmountSkeleton, SummaryRowsSkeleton } from "./skeleton-parts";

/** One class per line placeholder: shown when the remembered cart has that many lines (`countTokens`). */
const LINE_SHOWN = [
    "group-data-[lines~=l1]/cart:block",
    "group-data-[lines~=l2]/cart:block",
    "group-data-[lines~=l3]/cart:block",
    "group-data-[lines~=l4]/cart:block",
] as const;

/**
 * `/cart` while it loads. The page is the same cached one for everyone, so {@link CartLinesMark}
 * picks the shape before the first paint: a browser that had a cart sees that many lines, the summary
 * and the checkout bar; everyone else sees the empty cart's shape, which promises no items.
 */
export function CartSkeleton() {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const tc = useTranslations("bazaar.common");
    return (
        <div aria-busy="true" className="group/cart" suppressHydrationWarning>
            <CartLinesMark />
            <ShellHide parts={["mobile-footer"]} />
            <output className="sr-only">{tc("loading")}</output>
            <Container className={CART_PAGE}>
                <div inert>
                    <Tabs
                        value="cart"
                        listClassName={CART_TABS}
                        items={[
                            {
                                value: "cart",
                                label: (
                                    <>
                                        {t("tabCart")}
                                        <Skeleton className="hidden size-5 rounded-pill group-data-lines/cart:block" />
                                    </>
                                ),
                            },
                            { value: "next", label: t("tabNext") },
                        ]}
                    />
                </div>
                <div className={cn(CART_PANEL, "group-data-lines/cart:hidden")}>
                    <EmptyCartSkeleton />
                </div>
                <div className={cn(CART_PANEL, "hidden group-data-lines/cart:block")}>
                    <FilledCartSkeleton />
                </div>
                <div className={CART_RAILS}>
                    <ProductRailSkeleton className="hidden group-data-lines/cart:flex" />
                    <PopularSkeleton />
                    <ProductRailSkeleton title={tb("recent")} icon={History} className="hidden in-data-viewed:flex" />
                </div>
            </Container>
        </div>
    );
}

/** The best sellers under an empty cart: a rail is as tall as its tallest card, which the shop's list tells. */
async function PopularSkeleton() {
    const [t, shape] = await Promise.all([
        getTranslations("bazaar.cart"),
        listingShape({ sort: "popularity", limit: POPULAR_LIMIT }),
    ]);
    const cards = shape?.cards ?? [];
    return (
        <ProductRailSkeleton
            title={t("popular")}
            icon={Flame}
            countdown={cards.some((card) => card.countdown)}
            sold={cards.some((card) => card.sold)}
            className="group-data-lines/cart:hidden"
        />
    );
}

/** The empty cart's box: its icon, with the words still open (the cart may turn out to have items). */
function EmptyCartSkeleton() {
    return (
        <div className={CART_EMPTY}>
            <EmptyState
                icon={ShoppingCart}
                title={<SkeletonText widths={["w-40"]} />}
                body={<SkeletonText widths={["w-72"]} />}
                action={<Skeleton className="h-11 w-25 rounded-control" />}
            />
        </div>
    );
}

function FilledCartSkeleton() {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const checkout = (className: string) => (
        <ButtonLink
            href={routes.checkout.start.generate()}
            size="lg"
            className={className}
            iconStart={<LockKeyhole aria-hidden="true" className="size-4.5" />}
        >
            {t("checkout")}
        </ButtonLink>
    );
    return (
        <div className={CART_COLUMNS}>
            <div className={CART_LINES}>
                <div className={CART_LINES_HEAD}>
                    <p className={CART_HEADING}>{t("title")}</p>
                    <SkeletonText className={CART_LINES_COUNT} widths={["w-9"]} />
                </div>
                <div>
                    {LINE_SHOWN.map((shown, index) => (
                        <CartLineSkeleton key={shown} className={cn("hidden", index > 0 && "border-t border-divider", shown)} />
                    ))}
                </div>
            </div>
            <div className="space-y-3">
                <div className={SUMMARY_BAND} />
                <div className={SUMMARY_CARD}>
                    <p className={CART_HEADING}>{t("summary")}</p>
                    <SummaryRowsSkeleton
                        itemsLabel={<LabelSkeleton>{tb("itemsPrice", { count: 2, formatted: "2" })}</LabelSkeleton>}
                        shippingLabel={t("shipping")}
                        shippingNote={t("shippingAtCheckout")}
                        totalLabel={tb("payable")}
                    />
                    <div className="hidden lg:block">{checkout("w-full")}</div>
                    <p className={SUMMARY_NOTE}>
                        <Truck aria-hidden="true" className={SUMMARY_NOTE_ICON} />
                        {tb("shippingNote")}
                    </p>
                </div>
                <div className={COUPON_CARD}>
                    <p className="flex min-h-12 items-center gap-2 text-body font-medium text-foreground">
                        <TicketPercent aria-hidden="true" className="size-5 text-accent-ink" />
                        <span className="flex-1">{tb("couponToggle")}</span>
                        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
                    </p>
                </div>
                <p className={TRUST_LINE}>
                    <ShieldCheck aria-hidden="true" className="size-4 text-success-ink" />
                    {t("trustSecure")}
                </p>
            </div>
            <StickyActionBar>
                {checkout("flex-1")}
                <div className={BAR_TOTAL}>
                    <span className="text-caption text-muted-foreground">{tb("payable")}</span>
                    <AmountSkeleton size="lg" className="w-32" />
                </div>
            </StickyActionBar>
        </div>
    );
}

/** One cart line: the image, an empty stepper, the name (two lines on phones, one on desktop), stock and price. */
function CartLineSkeleton({ className }: { className: string }) {
    return (
        <div aria-hidden="true" className={cn(LINE_ITEM, className)}>
            <div className={LINE_ROW}>
                <div className={LINE_MEDIA}>
                    <span className={LINE_IMAGE}>
                        <Skeleton className="size-full rounded-card" />
                    </span>
                    <span className="h-9.5 w-26.5 shrink-0 rounded-control border border-border bg-surface shadow-xs" />
                </div>
                <div className={LINE_DETAILS}>
                    <SkeletonText className={cn(LINE_NAME, "lg:hidden")} lines={2} widths={["w-11/12", "w-2/3"]} />
                    <SkeletonText className={cn(LINE_NAME, "hidden lg:block")} widths={["w-3/5"]} />
                    <SkeletonText className={LINE_NOTE} widths={["w-24"]} />
                    <div className={LINE_FOOT}>
                        <AmountSkeleton size="md" />
                        <span className="flex h-8 items-center">
                            <Skeleton shape="line" className="w-20" />
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
