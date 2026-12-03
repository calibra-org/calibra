"use client";

import { UserRoundCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { type AccountWelcome, takeAccountWelcome } from "#/lib/checkout-account";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { ButtonLink } from "../ui/button";

/**
 * The success page's note for a guest whose order just signed them up (or in): "your account was
 * created" with a way into it, plus any earlier guest orders the verified phone brought along. The
 * checkout leaves the note in session storage, so it survives the payment gateway round-trip and is
 * shown once.
 */
export function AccountWelcomeNote({ signedIn }: { signedIn: boolean }) {
    const t = useTranslations("checkout.account");
    const locale = useLocale();
    const [welcome, setWelcome] = useState<AccountWelcome | null>(null);

    useEffect(() => {
        // oxlint-disable-next-line react/set-state-in-effect -- session storage only exists after hydration; the note is read once on arrival
        setWelcome(takeAccountWelcome());
    }, []);

    if (!welcome || !signedIn) return null;
    return (
        <section
            data-testid="account-welcome"
            aria-live="polite"
            className="flex flex-col gap-3 rounded-tile border border-divider bg-success-soft p-4 text-start"
        >
            <div className="flex gap-3">
                <UserRoundCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success-ink" />
                <div className="min-w-0 space-y-1">
                    <h2 className="text-body font-bold text-foreground">
                        {welcome.created ? t("createdTitle") : t("signedInTitle")}
                    </h2>
                    <p className="text-body-sm text-foreground">{welcome.created ? t("createdBody") : t("signedInBody")}</p>
                    {welcome.claimedOrders > 0 ? (
                        <p className="text-body-sm text-foreground">
                            {t("claimed", {
                                count: welcome.claimedOrders,
                                formatted: formatNumber(welcome.claimedOrders, locale),
                            })}
                        </p>
                    ) : null}
                </div>
            </div>
            <ButtonLink href={routes.account.overview.generate()} variant="outline" size="sm" className="self-start">
                {t("goToAccount")}
            </ButtonLink>
        </section>
    );
}
