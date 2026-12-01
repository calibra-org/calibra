"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminSettingsGroupValues, type SettingsGroupKey, useUpdateSettingsGroup } from "#/lib/queries/settings-groups";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

/**
 * One settings toggle (notification events; also the checkout group's switches): event name as the label, description below, switch at the end. Writes
 * through settle-then-persist — the switch flips instantly, the PATCH fires once the operator stops
 * fiddling and only when the final value differs from the server's (the API no-ops same values).
 */
export function NotificationToggleRow({
    group = "notifications",
    settingKey,
    committed,
    label,
    help,
}: {
    /** The registry group the key is stored in. */
    group?: SettingsGroupKey;
    settingKey: keyof AdminSettingsGroupValues;
    committed: boolean;
    label: string;
    help: string;
}) {
    const t = useTranslations("Settings.notificationsPage");
    const id = useId();
    const update = useUpdateSettingsGroup(group);
    const { pending, isDebouncing, isSaving, setPending } = useSettleMutation<boolean, unknown>({
        committedValue: committed,
        mutate: (next) =>
            update.mutateAsync({ [settingKey]: next } as AdminSettingsGroupValues).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });

    return (
        <li className="flex items-center justify-between gap-4 py-3">
            <div className="flex min-w-0 flex-col gap-0.5">
                <label htmlFor={id} className="font-medium text-ui">
                    {label}
                </label>
                <p className="text-muted-foreground text-meta">
                    {help}
                    {isSaving || isDebouncing ? (
                        <span className="ms-2 text-muted-foreground/80">{isSaving ? t("saving") : t("pendingSave")}</span>
                    ) : null}
                </p>
            </div>
            <Switch id={id} checked={pending} onCheckedChange={() => setPending(!pending)} className="shrink-0" />
        </li>
    );
}
