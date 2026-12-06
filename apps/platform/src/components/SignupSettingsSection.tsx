"use client";

import { useLocale, useTranslations } from "next-intl";

import { Code } from "#/components/Code";
import { FormSection } from "#/components/Panel";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { Skeleton } from "#/components/ui/skeleton";
import { formatNumber } from "#/lib/format";
import { useSignupSettings } from "#/lib/queries";
import type { SignupSettings } from "#/lib/types";

const MODE_TONE: Record<SignupSettings["mode"], PillTone> = { closed: "neutral", review: "warning", open: "success" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-4 border-border-subtle border-b py-2 text-sm last:border-b-0">
            <span className="text-muted-foreground">{label}</span>
            <span className="text-end">{children}</span>
        </div>
    );
}

/**
 * Settings → «ثبت‌نام آنلاین»: the self-serve signup settings the api runs with (PLAN 8.7). Read-only
 * on purpose: signup is switched by env on the server (`SIGNUP_MODE`, closed by default, and the other
 * `SIGNUP_*` keys), so opening it to the public is a deliberate server change and an api restart,
 * never a stray click. The section names the variable to change.
 */
export function SignupSettingsSection() {
    const t = useTranslations("Signup");
    const locale = useLocale();
    const settings = useSignupSettings();
    const data = settings.data;

    return (
        <FormSection
            title={t("settingsTitle")}
            description={
                <>
                    {t("settingsBody")} <Code>SIGNUP_MODE</Code>
                </>
            }
        >
            {settings.isPending ? (
                <Skeleton className="h-40 w-full" />
            ) : data ? (
                <div className="flex flex-col">
                    <Row label={t("settingsMode")}>
                        <StatusPill tone={MODE_TONE[data.mode]}>{t(`mode_${data.mode}`)}</StatusPill>
                    </Row>
                    <Row label={t("settingsTrialDays")}>{t("days", { n: formatNumber(data.trial_days, locale) })}</Row>
                    <Row label={t("settingsShopsPerAccount")}>{formatNumber(data.account_max_shops, locale)}</Row>
                    <Row label={t("settingsShopCooldown")}>
                        {t("days", { n: formatNumber(data.account_shop_cooldown_days, locale) })}
                    </Row>
                    <Row label={t("settingsSmsCap")}>{t("perHour", { n: formatNumber(data.sms_hourly_cap, locale) })}</Row>
                    <Row label={t("settingsSmsDriver")}>
                        <Code>{data.sms_driver}</Code>
                    </Row>
                    <Row label={t("settingsBlocked")}>{formatNumber(data.blocked_slugs, locale)}</Row>
                    <Row label={t("settingsEnvironment")}>
                        <Code>{data.environment}</Code>
                        {data.environment === "staging" ? (
                            <span className="ms-2 text-muted-foreground text-xs">
                                {t("settingsTestPhones", { n: formatNumber(data.test_phones, locale) })}
                            </span>
                        ) : null}
                    </Row>
                    {data.mode !== "closed" && data.sms_driver === "log" ? (
                        <p role="alert" className="mt-3 text-danger text-xs">
                            {t("settingsLogDriver")}
                        </p>
                    ) : null}
                </div>
            ) : (
                <p className="text-muted-foreground text-sm">{t("error")}</p>
            )}
        </FormSection>
    );
}
