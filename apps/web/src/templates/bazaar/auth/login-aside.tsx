"use client";

import { BellRing, Heart, type LucideIcon, PackageSearch } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useCart } from "#/lib/client/use-cart";
import { useHydrated } from "#/lib/client/use-hydrated";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";

import { useLoginIntent } from "./login-intent";

/** What an account really does in every shop, in the order shoppers use it. */
const BENEFITS: { key: "orders" | "lists" | "alerts"; icon: LucideIcon }[] = [
    { key: "orders", icon: PackageSearch },
    { key: "lists", icon: Heart },
    { key: "alerts", icon: BellRing },
];

/**
 * What waits behind the sign-in: the shopper's own cart when they came from the checkout, else what
 * an account gives them. `panel` sits on the shop's colour beside the form (desktop), `plain` under
 * the form (phones), so a cart that streams in late never moves the field.
 */
export function LoginAside({ tone, shop }: { tone: "panel" | "plain"; shop: string }) {
    const t = useTranslations("bazaar.auth");
    const intent = useLoginIntent();
    const hydrated = useHydrated();
    const { cart, count } = useCart();
    const panel = tone === "panel";

    if (hydrated && intent === "checkout" && cart && count > 0) return <WaitingCart cart={cart} count={count} panel={panel} />;

    return (
        <div className={cn("flex flex-col", panel ? "gap-5" : "gap-4")}>
            <h2 className={cn("font-bold text-balance", panel ? "text-display" : "text-title-sm text-foreground")}>
                {t("benefits.title", { shop })}
            </h2>
            <ul className={cn("flex flex-col", panel ? "gap-3.5" : "gap-3")}>
                {BENEFITS.map(({ key, icon: Icon }) => (
                    <li
                        key={key}
                        className={cn("flex items-center gap-3", panel ? "text-title-sm" : "text-body text-muted-foreground")}
                    >
                        <Icon
                            aria-hidden="true"
                            strokeWidth={1.7}
                            className={cn("shrink-0", panel ? "size-6" : "size-5 text-accent-ink")}
                        />
                        {t(`benefits.${key}`)}
                    </li>
                ))}
            </ul>
        </div>
    );
}

function WaitingCart({
    cart,
    count,
    panel,
}: {
    cart: NonNullable<ReturnType<typeof useCart>["cart"]>;
    count: number;
    panel: boolean;
}) {
    const t = useTranslations("bazaar.auth");
    const locale = useLocale();
    return (
        <div className={cn("flex flex-col", panel ? "gap-5" : "gap-4")} data-testid="login-cart">
            <h2 className={cn("font-bold text-balance", panel ? "text-display" : "text-title-sm text-foreground")}>
                {t("cart.title")}
            </h2>
            <p
                className={cn(
                    "flex items-center justify-between gap-3 text-body text-muted-foreground",
                    panel && "rounded-card bg-surface p-4",
                )}
            >
                <span>{t("cart.count", { count, formatted: formatNumber(count, locale) })}</span>
                <Amount value={cart.totals.grand_total} size="md" className="text-foreground" />
            </p>
        </div>
    );
}
