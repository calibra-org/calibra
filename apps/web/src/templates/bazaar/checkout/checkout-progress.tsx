import { Check, CreditCard, MapPin, ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { FOCUS_RING } from "../ui/styles";

export type CheckoutStepKey = "delivery" | "payment";

/**
 * The checkout's three-stop progress line: Cart (done, links back) → Address & delivery → Payment.
 * The current stop is accent and marked `aria-current="step"`; done stops show a check. Compact
 * icons on phones, labels under them everywhere.
 */
export function CheckoutProgress({ step, onDelivery }: { step: CheckoutStepKey; onDelivery?: () => void }) {
    const t = useTranslations("bazaar.checkout");
    const stops = [
        { key: "cart", label: t("stepCart"), Icon: ShoppingCart, done: true, current: false },
        { key: "delivery", label: t("stepDelivery"), Icon: MapPin, done: step === "payment", current: step === "delivery" },
        { key: "payment", label: t("stepPayment"), Icon: CreditCard, done: false, current: step === "payment" },
    ] as const;
    return (
        <nav aria-label={t("progress")} className="py-3 lg:py-4">
            <ol className="mx-auto flex max-w-xl items-start">
                {stops.map((stop, index) => {
                    const circle = (
                        <span
                            className={cn(
                                "relative grid size-8 place-items-center rounded-full border-2 transition-colors",
                                stop.current && "border-accent bg-accent text-accent-foreground",
                                stop.done && "border-accent bg-accent-soft text-accent-ink",
                                !stop.current && !stop.done && "border-border bg-surface text-muted-foreground",
                            )}
                        >
                            {stop.done ? (
                                <Check aria-hidden="true" strokeWidth={3} className="size-4" />
                            ) : (
                                <stop.Icon aria-hidden="true" className="size-4" />
                            )}
                        </span>
                    );
                    const label = (
                        <span
                            className={cn(
                                "text-caption whitespace-nowrap lg:text-body-sm",
                                stop.current ? "font-bold text-accent-ink" : "text-muted-foreground",
                            )}
                        >
                            {stop.label}
                        </span>
                    );
                    let body = (
                        <span className="flex flex-col items-center gap-1.5">
                            {circle}
                            {label}
                        </span>
                    );
                    if (stop.key === "cart") {
                        body = (
                            <ShopLink
                                href={routes.cart.generate()}
                                className={cn("flex flex-col items-center gap-1.5 rounded-control", FOCUS_RING)}
                            >
                                {circle}
                                {label}
                            </ShopLink>
                        );
                    } else if (stop.key === "delivery" && stop.done && onDelivery) {
                        body = (
                            <button
                                type="button"
                                onClick={onDelivery}
                                className={cn("flex flex-col items-center gap-1.5 rounded-control", FOCUS_RING)}
                            >
                                {circle}
                                {label}
                            </button>
                        );
                    }
                    return (
                        <li
                            key={stop.key}
                            aria-current={stop.current ? "step" : undefined}
                            className="relative flex flex-1 flex-col items-center"
                        >
                            {index > 0 ? (
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "absolute top-4 start-[calc(-50%+1.25rem)] h-0.5 w-[calc(100%-2.5rem)] rounded-pill",
                                        stop.done || stop.current ? "bg-accent" : "bg-border",
                                    )}
                                />
                            ) : null}
                            {body}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
