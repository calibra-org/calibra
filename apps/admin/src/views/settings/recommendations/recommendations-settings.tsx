"use client";

import { useTranslations } from "next-intl";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { useSettingsGroup } from "#/lib/queries/settings-groups";

import { NotificationToggleRow } from "../notifications/notification-toggle-row";

/**
 * Settings → Recommendations. "Personal suggestions" (on by default, owner decision D-Q3): the
 * deals band and later the personal cards reorder the shop's real products around what each
 * shopper viewed. The switch writes through settle-then-persist like every other toggle in settings.
 */
export function RecommendationsSettings() {
    const t = useTranslations("Settings.recommendationsPage");
    const { data, isPending, refetch } = useSettingsGroup("recommendations");

    if (isPending) return <Skeleton className="h-40 w-full rounded-lg" />;
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("personal.title")}</CardTitle>
                <CardDescription>{t("personal.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-0">
                <ul className="flex flex-col divide-y divide-border">
                    <NotificationToggleRow
                        group="recommendations"
                        settingKey="personalization"
                        committed={data.values.personalization !== false}
                        label={t("personal.personalization")}
                        help={t("personal.personalizationHelp")}
                    />
                </ul>
            </CardContent>
        </Card>
    );
}
