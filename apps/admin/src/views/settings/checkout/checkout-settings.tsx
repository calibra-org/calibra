"use client";

import { useTranslations } from "next-intl";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { Link } from "#/lib/i18n/navigation";
import { useSettingsGroup } from "#/lib/queries/settings-groups";
import { routes } from "#/lib/routes";

import { NotificationToggleRow } from "../notifications/notification-toggle-row";

/**
 * Settings → Checkout. "Create an account automatically for guest buyers" (on by default): a
 * guest confirms their mobile with a texted code just before the order is placed and the purchase
 * signs them up — or into the account that already owns the number — with the order, the address
 * and their earlier guest orders in it. Off: guests check out without an account and no code is
 * asked. The switch writes through settle-then-persist like every other toggle in settings.
 */
export function CheckoutSettings() {
    const t = useTranslations("Settings.checkoutPage");
    const { data, isPending, refetch } = useSettingsGroup("checkout");

    if (isPending) return <Skeleton className="h-48 w-full rounded-lg" />;
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("accounts.title")}</CardTitle>
                <CardDescription>{t("accounts.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-0">
                <ul className="flex flex-col divide-y divide-border">
                    <NotificationToggleRow
                        group="checkout"
                        settingKey="guest_auto_account"
                        committed={Boolean(data.values.guest_auto_account)}
                        label={t("accounts.guestAutoAccount")}
                        help={t("accounts.guestAutoAccountHelp")}
                    />
                </ul>
                <p className="text-muted-foreground text-meta">
                    {t("accounts.welcomeHint")}{" "}
                    <Link
                        href={routes.settings.group.generate({ group: "notifications" })}
                        className="font-medium text-foreground underline-offset-4 hover:underline"
                    >
                        {t("accounts.welcomeLink")}
                    </Link>
                </p>
            </CardContent>
        </Card>
    );
}
