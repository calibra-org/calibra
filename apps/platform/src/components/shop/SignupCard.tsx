"use client";

import { useLocale, useTranslations } from "next-intl";

import { Panel } from "#/components/Panel";
import { StatusPill } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDate, formatDateTime, formatNumber, localizeDigits } from "#/lib/format";
import { useTenantSignup } from "#/lib/queries";
import type { TenantDetail } from "#/lib/types";

/** One label / value line of the card. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="min-w-0 truncate text-sm">{children}</dd>
        </div>
    );
}

function utmLine(utm: Record<string, string> | null): string | null {
    if (!utm) return null;
    const parts = ["source", "medium", "campaign"].map((key) => utm[key] ?? utm[`utm_${key}`]).filter(Boolean);
    return parts.length > 0 ? parts.join(" / ") : null;
}

/**
 * The shop page's «ثبت‌نام» card for a self-serve shop (PLAN 8.7, design 05 §5): when and under which
 * mode it signed up, the verified owner phone (masked, dialling the full number), attribution, the
 * trial end, the owner's first sign-in and first product, and how many other shops signed up from the
 * same network that day. While the shop waits in the review queue it offers Approve (maintenance
 * off) and Reject (archive), both through the existing lifecycle dialogs.
 */
export function SignupCard({ shop, onApprove, onReject }: { shop: TenantDetail; onApprove: () => void; onReject: () => void }) {
    const t = useTranslations("Signup");
    const locale = useLocale();
    const signup = useTenantSignup(shop.id, shop.signup !== null);
    const data = signup.data;
    const inReview = shop.pause_reason === "signup_review";
    const none = <span className="text-faint">—</span>;
    const attribution = data ? (utmLine(data.utm) ?? data.ref) : null;

    return (
        <Panel
            title={t("cardTitle")}
            description={inReview ? t("reviewHint") : undefined}
            action={
                inReview ? (
                    <>
                        <Button variant="outline" size="sm" onClick={onReject}>
                            {t("reject")}
                        </Button>
                        <Button variant="primary" size="sm" onClick={onApprove}>
                            {t("approve")}
                        </Button>
                    </>
                ) : shop.pause_reason === "trial_expired" ? (
                    <StatusPill tone="warning">{t("trialExpiredPill")}</StatusPill>
                ) : undefined
            }
        >
            {signup.isPending ? (
                <Skeleton className="h-24 w-full" />
            ) : data ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
                    <Row label={t("at")}>{formatDateTime(data.at, locale)}</Row>
                    <Row label={t("mode")}>{data.mode ? t(`mode_${data.mode}`) : none}</Row>
                    <Row label={t("phone")}>
                        {data.phone && data.phone_masked ? (
                            <a href={`tel:${data.phone}`} dir="ltr" className="underline-offset-4 hover:underline">
                                <bdi dir="ltr" className="font-mono tabular-nums">
                                    {localizeDigits(data.phone_masked, locale)}
                                </bdi>
                            </a>
                        ) : (
                            none
                        )}
                    </Row>
                    <Row label={t("trialEnds")}>{data.trial_ends_at ? formatDate(data.trial_ends_at, locale) : none}</Row>
                    <Row label={t("firstLogin")}>
                        {data.first_login_at ? formatDateTime(data.first_login_at, locale) : t("notYet")}
                    </Row>
                    <Row label={t("products")}>{formatNumber(data.products, locale)}</Row>
                    <Row label={t("attribution")}>{attribution ? <bdi dir="ltr">{attribution}</bdi> : none}</Row>
                    <Row label={t("network")}>
                        <span className={data.network_shops_24h > 0 ? "text-warning" : undefined}>
                            {data.network_shops_24h > 0
                                ? t("networkCount", { n: formatNumber(data.network_shops_24h, locale) })
                                : t("networkNone")}
                        </span>
                    </Row>
                </dl>
            ) : (
                <p className="text-muted-foreground text-sm">{t("error")}</p>
            )}
        </Panel>
    );
}
