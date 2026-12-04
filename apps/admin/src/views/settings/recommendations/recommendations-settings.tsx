"use client";

import { lazyComponent } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { useSettingsGroup } from "#/lib/queries/settings-groups";

import { NotificationToggleRow } from "../notifications/notification-toggle-row";

/** The controls ship in their own chunk (see `RecsControlsGroup`); the skeleton holds their first card's box. */
const RecsControls = lazyComponent(() => import("./recs-controls-group").then((m) => m.RecsControlsGroup), ControlsSkeleton);

function ControlsSkeleton() {
    return <Skeleton className="h-72 w-full rounded-lg" />;
}

/**
 * Settings → Recommendations (`docs/recommendations-reference.md`). "Personal suggestions" (on by
 * default, owner decision D-Q3): the deals band and the personal cards reorder the shop's real
 * products around what each shopper viewed. Then the merchant's controls: exclusions, category card
 * headlines and the explain view (URL sheets mounted here). The switch and the exclusion lists
 * autosave through settle-then-persist; the headline sheet saves on its button.
 */
export function RecommendationsSettings() {
    const { data, isPending, refetch } = useSettingsGroup("recommendations");
    return (
        <div className="flex flex-col gap-5">
            {isPending ? <Skeleton className="h-40 w-full rounded-lg" /> : null}
            {!isPending && data === undefined ? <QueryErrorState onRetry={() => void refetch()} /> : null}
            {data === undefined ? null : <PersonalCard personalization={data.values.personalization !== false} />}
            <RecsControls />
        </div>
    );
}

function PersonalCard({ personalization }: { personalization: boolean }) {
    const t = useTranslations("Settings.recommendationsPage");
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
                        committed={personalization}
                        label={t("personal.personalization")}
                        help={t("personal.personalizationHelp")}
                    />
                </ul>
            </CardContent>
        </Card>
    );
}
