"use client";

import { UserRoundCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { buttonClass } from "#/components/ui/button";
import { type AccountWelcome, takeAccountWelcome } from "#/lib/checkout-account";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/**
 * The success page's "your account was created" note for a guest whose order signed them up (or
 * in), read once from the session storage the checkout left it in (it survives the gateway trip).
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
        <div data-testid="account-welcome" aria-live="polite" className="mt-6 rounded-xl bg-success-soft p-4 text-start">
            <div className="flex gap-3">
                <UserRoundCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success-ink" />
                <div className="min-w-0 space-y-1 text-sm">
                    <p className="font-bold text-foreground">{welcome.created ? t("createdTitle") : t("signedInTitle")}</p>
                    <p className="text-foreground">{welcome.created ? t("createdBody") : t("signedInBody")}</p>
                    {welcome.claimedOrders > 0 ? (
                        <p className="text-foreground">
                            {t("claimed", {
                                count: welcome.claimedOrders,
                                formatted: formatNumber(welcome.claimedOrders, locale),
                            })}
                        </p>
                    ) : null}
                    <Link href={routes.account.overview.generate()} className={buttonClass("outline", "sm", "mt-2")}>
                        {t("goToAccount")}
                    </Link>
                </div>
            </div>
        </div>
    );
}
