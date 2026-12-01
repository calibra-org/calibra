"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Checkbox } from "#/components/ui/checkbox";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type ReturnAction, useReturn, useReturnAction } from "#/lib/queries/returns";
import { returnActionsFor, returnRefundTotal, returnStatusTone } from "#/lib/returns";

/**
 * One return request for the operator: items with refund estimates, the shopper's reason, text and
 * photos, and the next decision — approve / reject (with a note the shopper sees), mark received,
 * refund (through the regular refund flow, optional restock). Each is a discrete action that writes
 * immediately and notifies the shopper.
 */
export function ReturnDetail({ id }: { id: number }) {
    const t = useTranslations("Returns");
    const locale = useLocale() as Locale;
    const query = useReturn(id);
    const action = useReturnAction();
    const [note, setNote] = useState("");
    const [restock, setRestock] = useState(true);
    const [noteError, setNoteError] = useState(false);

    if (query.isPending) return <Skeleton className="h-96 w-full rounded-lg" />;
    if (!query.data) return <p className="text-muted-foreground">{t("notFound")}</p>;
    const row = query.data;
    const actions = returnActionsFor(row.status);

    const run = (kind: ReturnAction) => {
        if (kind === "reject" && note.trim().length < 3) {
            setNoteError(true);
            return;
        }
        setNoteError(false);
        action.mutate(
            { id: row.id, action: kind, note: note.trim() || null, restock },
            {
                onSuccess: () => {
                    setNote("");
                    toast.add({ title: t(`done.${kind}`), timeout: 2500, data: { tone: "success" } });
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("actionFailed"), timeout: 4000, data: { tone: "error" } }),
            },
        );
    };

    const dates: Array<[string, string | null]> = [
        ["requested", row.requested_at],
        ["decided", row.decided_at],
        ["received", row.received_at],
        ["refunded", row.refunded_at],
        ["cancelled", row.cancelled_at],
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title={
                    <span className="flex flex-wrap items-center gap-3">
                        {t("number", { number: formatOrderNumber(row.return_number, locale) })}
                        <StatusBadge tone={returnStatusTone(row.status)}>{t(`status.${row.status}`)}</StatusBadge>
                    </span>
                }
                subtitle={
                    <Link href={`/orders/${row.order_id}`} className="text-link hover:underline">
                        {t("forOrder", { number: formatOrderNumber(row.order_number ?? row.order_id, locale) })}
                    </Link>
                }
                actions={
                    <Link href="/returns" className="text-muted-foreground text-ui hover:text-foreground">
                        {t("backToList")}
                    </Link>
                }
            />

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex flex-col gap-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>{t("items")}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <ul className="divide-y divide-border">
                                {row.items.map((item) => (
                                    <li key={item.id} className="flex items-center gap-3 py-3 text-ui">
                                        <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted">
                                            {item.image_url ? (
                                                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns are configured per deployment
                                                <img src={item.image_url} alt="" className="size-full object-contain" />
                                            ) : null}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-medium">{item.name}</p>
                                            <p className="text-muted-foreground text-meta" dir="ltr">
                                                {item.sku}
                                            </p>
                                        </div>
                                        <span className="text-muted-foreground tabular-nums">
                                            × {formatNumber(item.quantity, locale)}
                                        </span>
                                        <span className="w-32 text-end font-medium tabular-nums">
                                            {formatMoney(item.refund_estimate, locale)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                            <div className="mt-3 flex justify-between border-t pt-3 font-semibold text-ui">
                                <span>{row.refund_amount === null ? t("refundEstimate") : t("refunded")}</span>
                                <span className="tabular-nums">
                                    {formatMoney(row.refund_amount ?? returnRefundTotal(row.items), locale)}
                                </span>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>{t("shopperRequest")}</CardTitle>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-3 text-ui">
                            <p>
                                <span className="text-muted-foreground">{t("columns.reason")}: </span>
                                <span className="font-medium">{t(`reasons.${row.reason}`)}</span>
                            </p>
                            {row.description ? <p className="whitespace-pre-line leading-7">{row.description}</p> : null}
                            {row.photos.length > 0 ? (
                                <ul className="flex flex-wrap gap-2">
                                    {row.photos.map((url) => (
                                        <li key={url}>
                                            <a
                                                href={url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="block size-24 overflow-hidden rounded-md border"
                                            >
                                                {/* oxlint-disable-next-line nextjs/no-img-element -- shopper-uploaded photo from the media bucket */}
                                                <img src={url} alt={t("photo")} className="size-full object-cover" />
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            {row.admin_note ? (
                                <p className="rounded-md bg-muted p-3">
                                    <span className="block font-medium text-muted-foreground text-meta">{t("shopNote")}</span>
                                    {row.admin_note}
                                </p>
                            ) : null}
                        </CardContent>
                    </Card>
                </div>

                <div className="flex flex-col gap-6">
                    {actions.length > 0 ? (
                        <Card>
                            <CardHeader>
                                <CardTitle>{t("nextStep")}</CardTitle>
                            </CardHeader>
                            <CardContent className="flex flex-col gap-3">
                                {actions.includes("approve") || actions.includes("receive") || actions.includes("reject") ? (
                                    <div className="flex flex-col gap-1.5">
                                        <Label htmlFor="return-note">
                                            {actions.includes("reject") ? t("noteDecision") : t("noteOptional")}
                                        </Label>
                                        <Textarea
                                            id="return-note"
                                            value={note}
                                            onChange={(e) => setNote(e.target.value)}
                                            maxLength={1000}
                                            aria-invalid={noteError || undefined}
                                        />
                                        {noteError ? <p className="text-danger text-meta">{t("noteRequired")}</p> : null}
                                    </div>
                                ) : null}
                                {actions.includes("refund") ? (
                                    <div className="flex items-center gap-2">
                                        <Checkbox
                                            id="return-restock"
                                            checked={restock}
                                            onCheckedChange={(value) => setRestock(value === true)}
                                        />
                                        <Label htmlFor="return-restock">{t("restock")}</Label>
                                    </div>
                                ) : null}
                                <div className="flex flex-wrap gap-2">
                                    {actions.map((kind) => (
                                        <Button
                                            key={kind}
                                            variant={returnActionVariant(kind, actions)}
                                            tone={kind === "reject" ? "danger" : undefined}
                                            disabled={action.isPending}
                                            onClick={() => run(kind)}
                                        >
                                            {kind === "refund"
                                                ? t("actions.refundAmount", {
                                                      amount: formatMoney(returnRefundTotal(row.items), locale),
                                                  })
                                                : t(`actions.${kind}`)}
                                        </Button>
                                    ))}
                                </div>
                                <p className="text-muted-foreground text-meta">{t(`help.${actions[0]}`)}</p>
                            </CardContent>
                        </Card>
                    ) : null}
                    <Card>
                        <CardHeader>
                            <CardTitle>{t("customer")}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-ui">
                            {row.customer ? (
                                <Link href={`/customers/${row.customer.id}`} className="font-medium text-link hover:underline">
                                    {row.customer.name || "—"}
                                </Link>
                            ) : (
                                "—"
                            )}
                            {row.customer?.phone ? (
                                <p className="text-muted-foreground" dir="ltr">
                                    {row.customer.phone}
                                </p>
                            ) : null}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader>
                            <CardTitle>{t("timeline")}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <dl className="flex flex-col gap-2 text-ui">
                                {dates
                                    .filter(([, value]) => value)
                                    .map(([key, value]) => (
                                        <div key={key} className="flex justify-between gap-3">
                                            <dt className="text-muted-foreground">{t(`dates.${key}`)}</dt>
                                            <dd className="tabular-nums">{formatDateTime(value!, locale)}</dd>
                                        </div>
                                    ))}
                                {row.decided_by?.name ? (
                                    <div className="flex justify-between gap-3">
                                        <dt className="text-muted-foreground">{t("decidedBy")}</dt>
                                        <dd>{row.decided_by.name}</dd>
                                    </div>
                                ) : null}
                            </dl>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

/**
 * One primary per view (design-system spec §5.1): the first forward action is the primary, the other
 * forward actions are secondary, and Reject is a danger outline.
 */
function returnActionVariant(kind: string, actions: readonly string[]): "primary" | "secondary" | "outline" {
    if (kind === "reject") return "outline";
    return actions.find((candidate) => candidate !== "reject") === kind ? "primary" : "secondary";
}
