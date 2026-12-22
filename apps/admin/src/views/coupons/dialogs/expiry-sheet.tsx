"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { formatDate } from "#/lib/format";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { useCoupon, useUpdateCoupon } from "#/lib/queries/coupons";
import { SheetBackButton, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import type { AdminCoupon } from "#/lib/types";
import { couponDateToIso, isoToCouponDate } from "#/views/coupons/detail/coupon-dates";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import { couponExpirySheet } from "./coupon-sheets-definition";

/**
 * Content of the `?sheets=coupons.expiry~<id>` layer: adjust one coupon's expiry, from a row's menu or
 * the editor's overflow. The "never expires" switch hides the date input when on; flipping it off
 * restores the input pre-filled with the current expiry (or today + 30 days when there was none).
 * «اعمال» patches `expires_at` (a same-value PATCH is a server no-op) and closes; a failure keeps the
 * sheet open with the reason.
 */
export function ExpirySheet(): ReactNode {
    const params = couponExpirySheet.useParams();
    const query = useCoupon(params?.id ?? null);
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    return <ExpiryForm coupon={query.data} />;
}

function ExpiryForm({ coupon }: { coupon: AdminCoupon }) {
    const t = useTranslations("Coupons.expirySheet");
    const feedbackT = useTranslations("Coupons.feedback");
    const locale = useLocale() as Locale;
    const close = useCloseSheet();
    const update = useUpdateCoupon(Number(coupon.id));
    const current = isoToCouponDate(coupon.expiresAt);
    const [neverExpires, setNeverExpires] = useState(current === "");
    const [date, setDate] = useState(current || defaultExpiry());
    const next = neverExpires ? "" : date;

    const submit = () =>
        update.mutate(
            { expires_at: neverExpires ? null : couponDateToIso(date, "end") },
            {
                onSuccess: () => {
                    toast.add({ title: feedbackT("expiryUpdated"), timeout: 2500, data: { tone: "success" } });
                    close({ discard: true });
                },
                onError: (error) =>
                    toast.add({
                        title: feedbackT("expiryFailed"),
                        description: proxyErrorMessage(error) ?? undefined,
                        timeout: 5000,
                        data: { tone: "error" },
                    }),
            },
        );

    return (
        <SheetGuard when={next !== current && !update.isPending}>
            <SheetHeader>
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle>{t("title")}</SheetTitle>
                </div>
                <SheetDescription>
                    <bdi dir="ltr">{coupon.code}</bdi>
                    {coupon.expiresAt === null ? null : ` · ${formatDate(coupon.expiresAt, locale)}`}
                </SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-4 p-4">
                <p className="text-muted-foreground text-ui">{t("description")}</p>
                <div className="rounded-md border border-border bg-inset px-3 py-2">
                    <SettingRow
                        htmlFor="coupon-never-expires"
                        label={t("neverExpires")}
                        hint={t("neverExpiresHint")}
                        control={
                            <Switch
                                id="coupon-never-expires"
                                aria-describedby="coupon-never-expires-hint"
                                checked={neverExpires}
                                onCheckedChange={setNeverExpires}
                            />
                        }
                    />
                </div>
                {!neverExpires && <IsoDateField label={t("date")} value={date} onChange={setDate} />}
            </div>
            <SheetFooter>
                <Button variant="outline" onClick={() => close({ discard: true })} disabled={update.isPending}>
                    {t("cancel")}
                </Button>
                <Button variant="primary" onClick={submit} isLoading={update.isPending}>
                    {t("apply")}
                </Button>
            </SheetFooter>
        </SheetGuard>
    );
}

function defaultExpiry(): string {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
}
