"use client";

import { useTranslations } from "next-intl";
import { parseAsStringEnum, useQueryState } from "nuqs";
import type { ReactNode } from "react";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { Mail, MessageSquare } from "#/icons";
import { type AdminSettingsGroup, useSettingsGroup } from "#/lib/queries/settings-groups";
import { cn } from "#/lib/utils";

import { NotificationToggleRow } from "./notification-toggle-row";
import { QuietHoursCard } from "./quiet-hours-card";
import { SmsAccountCard } from "./sms-account-card";

const TABS = ["sms", "email"] as const;
type NotificationsTab = (typeof TABS)[number];

/** Order events in the order a shopper experiences them. */
const ORDER_EVENTS = ["order_placed", "order_paid", "order_shipped", "order_cancelled", "order_refunded"] as const;
const RETURN_EVENTS = ["return_requested", "return_approved", "return_rejected"] as const;

/** Shopper-requested product alerts ("tell me when it's back / cheaper"). */
const ALERT_EVENTS = ["product_back_in_stock", "product_price_drop"] as const;

/** Shopper account messages (a guest's first purchase created their account). */
const ACCOUNT_EVENTS = ["account_welcome"] as const;

const tabParser = parseAsStringEnum<NotificationsTab>([...TABS]).withDefault("sms");

/**
 * Settings → Notifications, split by channel. The tab lives in the URL (`?tab=sms|email`) so a
 * link lands on the right channel. The SMS tab holds the per-event SMS toggles, quiet hours and
 * the shop's SMS account (own provider, OTP template, test send); the Email tab holds the email
 * toggles. Toggles write through settle-then-persist; the account form saves explicitly.
 */
export function NotificationsSettings() {
    const t = useTranslations("Settings.notificationsPage");
    const [tab, setTab] = useQueryState("tab", tabParser);
    const { data, isPending, refetch } = useSettingsGroup("notifications");

    return (
        <Tabs variant="line" value={tab} onValueChange={(value) => void setTab(value as NotificationsTab)} className="gap-5">
            <TabsList withIndicator={false} withBorder={false} className="min-h-0 gap-1.5">
                {TABS.map((key) => (
                    <TabsTrigger
                        key={key}
                        value={key}
                        className={cn(
                            "h-8 gap-1.5 rounded-md border border-transparent px-3 text-sm",
                            "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                            "data-[active]:border-border data-[active]:bg-accent data-[active]:text-foreground",
                        )}
                    >
                        {key === "sms" ? (
                            <MessageSquare className="size-3.5" aria-hidden />
                        ) : (
                            <Mail className="size-3.5" aria-hidden />
                        )}
                        {t(`tabs.${key}`)}
                    </TabsTrigger>
                ))}
            </TabsList>

            <TabsContent value="sms" className="flex flex-col gap-6">
                <GroupGate data={data} isPending={isPending} onRetry={() => void refetch()}>
                    {(group) => (
                        <>
                            <EventsCard title={t("orders.title")} description={t("orders.smsSubtitle")}>
                                {ORDER_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_sms`}
                                        committed={Boolean(group.values[`${type}_sms`])}
                                        label={t(`events.${type}`)}
                                        help={t(`sms.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                            <EventsCard title={t("returns.title")} description={t("returns.smsSubtitle")}>
                                {RETURN_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_sms`}
                                        committed={Boolean(group.values[`${type}_sms`])}
                                        label={t(`events.${type}`)}
                                        help={t(`sms.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                        </>
                    )}
                </GroupGate>
                <GroupGate data={data} isPending={isPending} onRetry={() => void refetch()}>
                    {(group) => (
                        <EventsCard title={t("alerts.title")} description={t("alerts.smsSubtitle")}>
                            {ALERT_EVENTS.map((type) => (
                                <NotificationToggleRow
                                    key={type}
                                    settingKey={`${type}_sms`}
                                    committed={Boolean(group.values[`${type}_sms`])}
                                    label={t(`events.${type}`)}
                                    help={t(`sms.${type}`)}
                                />
                            ))}
                        </EventsCard>
                    )}
                </GroupGate>
                <GroupGate data={data} isPending={isPending} onRetry={() => void refetch()}>
                    {(group) => (
                        <EventsCard title={t("accounts.title")} description={t("accounts.smsSubtitle")}>
                            {ACCOUNT_EVENTS.map((type) => (
                                <NotificationToggleRow
                                    key={type}
                                    settingKey={`${type}_sms`}
                                    committed={Boolean(group.values[`${type}_sms`])}
                                    label={t(`events.${type}`)}
                                    help={t(`sms.${type}`)}
                                />
                            ))}
                        </EventsCard>
                    )}
                </GroupGate>
                <GroupGate data={data} isPending={isPending} onRetry={() => void refetch()}>
                    {(group) => <QuietHoursCard group={group} />}
                </GroupGate>
                <SmsAccountCard />
            </TabsContent>

            <TabsContent value="email" className="flex flex-col gap-6">
                <GroupGate data={data} isPending={isPending} onRetry={() => void refetch()}>
                    {(group) => (
                        <>
                            <EventsCard title={t("orders.title")} description={t("orders.emailSubtitle")}>
                                {ORDER_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_email`}
                                        committed={Boolean(group.values[`${type}_email`])}
                                        label={t(`events.${type}`)}
                                        help={t(`email.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                            <EventsCard title={t("returns.title")} description={t("returns.emailSubtitle")}>
                                {RETURN_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_email`}
                                        committed={Boolean(group.values[`${type}_email`])}
                                        label={t(`events.${type}`)}
                                        help={t(`email.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                            <EventsCard title={t("alerts.title")} description={t("alerts.emailSubtitle")}>
                                {ALERT_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_email`}
                                        committed={Boolean(group.values[`${type}_email`])}
                                        label={t(`events.${type}`)}
                                        help={t(`email.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                            <EventsCard title={t("accounts.title")} description={t("accounts.emailSubtitle")}>
                                {ACCOUNT_EVENTS.map((type) => (
                                    <NotificationToggleRow
                                        key={type}
                                        settingKey={`${type}_email`}
                                        committed={Boolean(group.values[`${type}_email`])}
                                        label={t(`events.${type}`)}
                                        help={t(`email.${type}`)}
                                    />
                                ))}
                            </EventsCard>
                            <EventsCard title={t("owner.title")} description={t("owner.subtitle")}>
                                <NotificationToggleRow
                                    settingKey="owner_new_order_email"
                                    committed={Boolean(group.values.owner_new_order_email)}
                                    label={t("events.owner_new_order")}
                                    help={t("email.owner_new_order")}
                                />
                            </EventsCard>
                        </>
                    )}
                </GroupGate>
            </TabsContent>
        </Tabs>
    );
}

function GroupGate({
    data,
    isPending,
    onRetry,
    children,
}: {
    data: AdminSettingsGroup | undefined;
    isPending: boolean;
    onRetry: () => void;
    children: (group: AdminSettingsGroup) => ReactNode;
}) {
    if (isPending) return <Skeleton className="h-48 w-full rounded-xl" />;
    if (data === undefined) return <QueryErrorState onRetry={onRetry} />;
    return <>{children(data)}</>;
}

function EventsCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
                <ul className="flex flex-col divide-y divide-border">{children}</ul>
            </CardContent>
        </Card>
    );
}
