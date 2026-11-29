"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Spinner } from "#/components/ui/spinner";
import { toast } from "#/components/ui/toast";
import { Moon } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminSettingsGroup, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";

import { NotificationToggleRow } from "./notification-toggle-row";

const HH_MM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Quiet hours: order-update SMS created inside the window wait until it ends (Tehran time). The
 * on/off switch settles like the other toggles; the window itself is a discrete edit with a Save.
 */
export function QuietHoursCard({ group }: { group: AdminSettingsGroup }) {
    const t = useTranslations("Settings.notificationsPage.quietHours");
    const update = useUpdateSettingsGroup("notifications");
    const committedStart = String(group.values.quiet_hours_start ?? "22:00");
    const committedEnd = String(group.values.quiet_hours_end ?? "08:00");
    const [start, setStart] = useState(committedStart);
    const [end, setEnd] = useState(committedEnd);
    const enabled = Boolean(group.values.quiet_hours_enabled);

    const valid = HH_MM.test(start) && HH_MM.test(end);
    const dirty = start !== committedStart || end !== committedEnd;

    const save = () => {
        if (!valid || !dirty) return;
        update.mutate(
            { quiet_hours_start: start, quiet_hours_end: end },
            {
                onSuccess: () => toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } }),
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                    <Moon className="size-4 text-muted-foreground" aria-hidden />
                    {t("title")}
                </CardTitle>
                <CardDescription>{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-0">
                <ul className="flex flex-col">
                    <NotificationToggleRow
                        settingKey="quiet_hours_enabled"
                        committed={enabled}
                        label={t("enabled")}
                        help={t("enabledHelp")}
                    />
                </ul>
                <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="quiet-hours-start" className="text-sm">
                            {t("start")}
                        </Label>
                        <Input
                            id="quiet-hours-start"
                            type="time"
                            dir="ltr"
                            step={60}
                            value={start}
                            disabled={!enabled}
                            onChange={(event) => setStart(event.target.value)}
                            className="w-32"
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="quiet-hours-end" className="text-sm">
                            {t("end")}
                        </Label>
                        <Input
                            id="quiet-hours-end"
                            type="time"
                            dir="ltr"
                            step={60}
                            value={end}
                            disabled={!enabled}
                            onChange={(event) => setEnd(event.target.value)}
                            className="w-32"
                        />
                    </div>
                    <Button
                        type="button"
                        onClick={save}
                        disabled={!enabled || !valid || !dirty || update.isPending}
                        className="gap-2"
                    >
                        {update.isPending ? <Spinner className="size-4" /> : null}
                        {t("save")}
                    </Button>
                </div>
                <p className="text-muted-foreground text-xs">{t("note")}</p>
            </CardContent>
        </Card>
    );
}
