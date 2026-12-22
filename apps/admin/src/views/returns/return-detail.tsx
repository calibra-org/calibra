"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { ActivityFeed } from "#/components/record/activity-feed";
import { CopyButton } from "#/components/record/copy-field";
import { Field } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { NextStepCallout } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { SettingRow } from "#/components/record/setting-row";
import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import type { ActivityItem } from "#/lib/activity/activity";
import { formatPhone, phoneHref } from "#/lib/customer-display";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { type AdminReturnRequest, type ReturnAction, useReturn, useReturnAction } from "#/lib/queries/returns";
import { returnNextStep, returnRefundTotal, returnStatusTone } from "#/lib/returns";
import { routes } from "#/lib/routes";
import type { MoneyMinor, OrderStatus } from "#/lib/types";
import { useReportMenuItem } from "#/views/support/report-problem";

/**
 * `/returns/[id]` (`docs/detail-pages.md` §4.B): archetype A, an action record. Resolves which record
 * to show, then {@link ReturnRecord}.
 */
export function ReturnDetail({ id }: { id: number }) {
    const t = useTranslations("Returns");
    const validId = Number.isInteger(id) && id > 0;
    const query = useReturn(validId ? id : 0);

    if (validId && query.isPending) return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;
    if (query.data !== undefined) return <ReturnRecord row={query.data} />;

    const notFound = !validId || proxyErrorStatus(query.error) === 404;
    return (
        <RecordPage
            archetype="single"
            header={{
                title: t("detailTitle"),
                back: { href: routes.returns.list.generate(), label: t("backToList") },
                sticky: false,
            }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.returns.list.generate()}
                        backLabel={t("backToList")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void query.refetch()} isRetrying={query.isRefetching} />
                )
            }
        />
    );
}

/** The return's history as feed items, built from its dated milestones (there is no separate log). */
export function returnActivity(
    row: Pick<
        AdminReturnRequest,
        | "id"
        | "status"
        | "requested_at"
        | "decided_at"
        | "received_at"
        | "refunded_at"
        | "cancelled_at"
        | "admin_note"
        | "refund_amount"
    >,
    t: (key: string, values?: Record<string, string>) => string,
    locale: Locale,
): ActivityItem[] {
    const items: ActivityItem[] = [];
    if (row.requested_at) {
        items.push({
            id: "requested",
            at: row.requested_at,
            actor: { kind: "customer" },
            kind: "requested",
            title: t("activity.requested"),
            tone: "warning",
        });
    }
    if (row.decided_at) {
        const rejected = row.status === "rejected";
        items.push({
            id: "decided",
            at: row.decided_at,
            actor: { kind: "user" },
            kind: "decided",
            title: rejected ? t("activity.rejected") : t("activity.approved"),
            body: row.admin_note ? t("activity.note", { note: row.admin_note }) : undefined,
            tone: rejected ? "danger" : "info",
        });
    }
    if (row.received_at) {
        items.push({
            id: "received",
            at: row.received_at,
            actor: { kind: "user" },
            kind: "received",
            title: t("activity.received"),
            tone: "info",
        });
    }
    if (row.refunded_at) {
        items.push({
            id: "refunded",
            at: row.refunded_at,
            actor: { kind: "user" },
            kind: "refunded",
            title: t("activity.refunded", {
                amount: row.refund_amount === null ? "" : formatMoney(row.refund_amount as MoneyMinor, locale),
            }),
            tone: "success",
        });
    }
    if (row.cancelled_at) {
        items.push({
            id: "cancelled",
            at: row.cancelled_at,
            actor: { kind: "customer" },
            kind: "cancelled",
            title: t("activity.cancelled"),
        });
    }
    return items;
}

type Pending = { kind: ReturnAction; row: AdminReturnRequest };

/**
 * One return request, read as a decision to make (§4.B): the header primary is the state's next step
 * (approve → mark received → refund), the callout says what is expected, the items show what comes
 * back and why, and the aside names the customer and the order. Every decision opens a dialog first;
 * the refund always confirms the amount and whether the items go back to stock.
 */
function ReturnRecord({ row }: { row: AdminReturnRequest }) {
    const t = useTranslations("Returns");
    const tTab = useTranslations("Tab.live");
    const locale = useLocale() as Locale;
    const [pending, setPending] = useState<Pending | null>(null);
    const step = returnNextStep(row.status);
    const reportItem = useReportMenuItem("return", { topic: "orders", ref: { kind: "return", id: row.id } });
    const estimate = returnRefundTotal(row.items);
    const amount = row.refund_amount ?? estimate;
    const orderNumber = formatOrderNumber(row.order_number ?? row.order_id, locale);
    const activity = useMemo(
        () => returnActivity(row, (key, values) => t(key as never, values as never), locale),
        [row, t, locale],
    );

    const actionLabel = (kind: ReturnAction) =>
        kind === "refund"
            ? t("actions.refundAmount", { amount: formatMoney(estimate as MoneyMinor, locale) })
            : t(`actions.${kind}`);

    const meta = [
        t("forOrder", { number: orderNumber }),
        row.customer?.name || null,
        row.requested_at ? t("meta.requested", { date: formatDate(row.requested_at, locale) }) : null,
    ]
        .filter((part) => part !== null)
        .join(" · ");

    useTabTitle(titleParts(tTab("return", { number: formatOrderNumber(row.return_number, locale) }), t(`status.${row.status}`)));

    return (
        <RecordPage
            archetype="split"
            header={{
                title: t("number", { number: formatOrderNumber(row.return_number, locale) }),
                back: { href: routes.returns.list.generate(), label: t("backToList") },
                badges: <StatusBadge tone={returnStatusTone(row.status)}>{t(`status.${row.status}`)}</StatusBadge>,
                subtitle: meta,
                overflow: <RecordOverflowMenu items={[{ ...reportItem, separatorBefore: false }]} />,
                actions:
                    step.secondary === null ? undefined : (
                        <Button type="button" variant="outline" size="sm" onClick={() => setPending({ kind: "reject", row })}>
                            {t("actions.reject")}
                        </Button>
                    ),
                primaryAction:
                    step.primary === null ? undefined : (
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => step.primary !== null && setPending({ kind: step.primary, row })}
                        >
                            {actionLabel(step.primary)}
                        </Button>
                    ),
            }}
            lead={<CustomerCard row={row} locale={locale} />}
            main={
                <>
                    <NextStepCallout
                        tone={step.tone}
                        title={t(`stepCallout.${step.key}.title`, { amount: formatMoney(amount as MoneyMinor, locale) })}
                        body={t(`stepCallout.${step.key}.body`)}
                        action={
                            step.secondary === null ? undefined : (
                                <Button
                                    type="button"
                                    size="sm"
                                    tone="danger"
                                    variant="secondary"
                                    className="md:hidden"
                                    onClick={() => setPending({ kind: "reject", row })}
                                >
                                    {t("actions.reject")}
                                </Button>
                            )
                        }
                    />
                    <ItemsCard row={row} locale={locale} />
                    <RefundCard row={row} locale={locale} estimate={estimate} />
                </>
            }
            aside={
                <>
                    <OrderCard row={row} locale={locale} orderNumber={orderNumber} />
                    <DetailsCard row={row} locale={locale} />
                </>
            }
            activity={
                <RecordCard title={t("timeline")}>
                    <ActivityFeed items={activity} emptyText={t("activity.empty")} />
                </RecordCard>
            }
        >
            <OverlayTarget target={pending} identity={(value) => `${value.kind}:${value.row.id}`}>
                {(value, { open }) => (
                    <ReturnActionDialog
                        open={open}
                        kind={value.kind}
                        row={value.row}
                        label={actionLabel(value.kind)}
                        estimate={estimate}
                        onClose={() => setPending(null)}
                    />
                )}
            </OverlayTarget>
        </RecordPage>
    );
}

/** «اقلام مرجوعی»: what comes back (variant and SKU under the name), then the customer's reason, text and photos. */
function ItemsCard({ row, locale }: { row: AdminReturnRequest; locale: Locale }) {
    const t = useTranslations("Returns");
    return (
        <RecordCard title={t("items")} description={t("itemsCount", { count: formatNumber(row.item_count, locale) })}>
            <ul className="-my-2 flex flex-col divide-y divide-border-subtle">
                {row.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-ui">
                        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-inset">
                            {item.image_url ? (
                                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns are configured per deployment
                                <img src={item.image_url} alt="" className="size-full object-contain" />
                            ) : null}
                        </span>
                        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                            <span className="line-clamp-2 font-medium text-foreground">
                                <bdi dir="auto">{item.name ?? "—"}</bdi>
                            </span>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-meta text-muted-foreground">
                                {item.variant_label ? <bdi dir="auto">{item.variant_label}</bdi> : null}
                                {item.variant_label && item.sku ? <span aria-hidden="true">·</span> : null}
                                {item.sku ? <bdi dir="ltr">{item.sku}</bdi> : null}
                            </span>
                        </div>
                        <div className="ms-auto flex shrink-0 items-center gap-3">
                            <span className="text-muted-foreground tabular-nums">
                                {t("quantity", { count: formatNumber(item.quantity, locale) })}
                            </span>
                            <span className="w-28 text-end font-medium tabular-nums">
                                {formatMoney(item.refund_estimate as MoneyMinor, locale)}
                            </span>
                        </div>
                    </li>
                ))}
            </ul>
            <div className="flex flex-col gap-2 rounded-md bg-inset p-3 text-ui">
                <p>
                    <span className="text-muted-foreground">{t("columns.reason")}: </span>
                    <span className="font-medium">{t(`reasons.${row.reason}`)}</span>
                </p>
                {row.description ? <p className="whitespace-pre-line leading-6">{row.description}</p> : null}
                {row.photos.length > 0 ? (
                    <ul className="flex flex-wrap gap-2 pt-1" aria-label={t("photos")}>
                        {row.photos.map((url) => (
                            <li key={url}>
                                <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block size-20 overflow-hidden rounded-md border border-border bg-card"
                                >
                                    {/* oxlint-disable-next-line nextjs/no-img-element -- shopper-uploaded photo from the media bucket */}
                                    <img src={url} alt={t("photo")} className="size-full object-cover" />
                                </a>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>
        </RecordCard>
    );
}

/** «بازپرداخت»: what will be (or was) returned to the customer, and the shop's note to them. */
function RefundCard({ row, locale, estimate }: { row: AdminReturnRequest; locale: Locale; estimate: number }) {
    const t = useTranslations("Returns");
    const done = row.refund_amount !== null;
    return (
        <RecordCard title={t("refundCard.title")}>
            <KeyValueList>
                <KeyValue
                    label={done ? t("refunded") : t("refundEstimate")}
                    value={
                        <span className="font-semibold tabular-nums">
                            {formatMoney((row.refund_amount ?? estimate) as MoneyMinor, locale)}
                        </span>
                    }
                />
                <KeyValue
                    label={t("refundCard.result")}
                    value={
                        done
                            ? t("refundCard.done", { date: row.refunded_at ? formatDate(row.refunded_at, locale) : "" })
                            : t("refundCard.notYet")
                    }
                />
                {row.admin_note ? (
                    <KeyValue label={t("shopNote")} value={<span className="whitespace-pre-line">{row.admin_note}</span>} />
                ) : null}
            </KeyValueList>
            {!done && row.status !== "rejected" && row.status !== "cancelled" ? (
                <p className="text-meta text-muted-foreground">{t("help.refund")}</p>
            ) : null}
        </RecordCard>
    );
}

/** The lead «مشتری»: who asked, linked to their record, with the phone one tap away. */
function CustomerCard({ row, locale }: { row: AdminReturnRequest; locale: Locale }) {
    const t = useTranslations("Returns");
    const customer = row.customer;
    return (
        <RecordCard title={t("customer")}>
            {customer === null ? (
                <p className="text-muted-foreground text-ui">{t("noCustomer")}</p>
            ) : (
                <div className="flex flex-col gap-1.5 text-ui">
                    <Link
                        href={routes.customers.detail.generate({ id: customer.id }) as never}
                        className="font-medium text-link hover:underline"
                    >
                        {customer.name || t("unnamed")}
                    </Link>
                    {customer.phone ? (
                        <span className="flex items-center gap-1">
                            <a href={phoneHref(customer.phone)} className="text-foreground tabular-nums hover:underline">
                                <bdi dir="ltr">{formatPhone(customer.phone, locale)}</bdi>
                            </a>
                            <CopyButton value={customer.phone} label={t("copyPhone")} />
                        </span>
                    ) : null}
                </div>
            )}
        </RecordCard>
    );
}

/** «سفارش»: the order this return belongs to, with its total and status. */
function OrderCard({ row, locale, orderNumber }: { row: AdminReturnRequest; locale: Locale; orderNumber: string }) {
    const t = useTranslations("Returns");
    return (
        <RecordCard title={t("orderCard")}>
            <div className="flex items-center justify-between gap-2 text-ui">
                <Link
                    href={routes.orders.detail.generate({ id: row.order_id }) as never}
                    className="font-medium text-link hover:underline"
                >
                    {t("forOrder", { number: orderNumber })}
                </Link>
                {row.order_status ? <OrderStatusBadge status={row.order_status as OrderStatus} /> : null}
            </div>
            {row.order_total_minor !== null && row.order_total_minor !== undefined ? (
                <KeyValueList>
                    <KeyValue label={t("orderTotal")} value={formatMoney(row.order_total_minor as MoneyMinor, locale)} />
                </KeyValueList>
            ) : null}
        </RecordCard>
    );
}

/** A reviewer's display name; an email (an older API's fallback) is never shown as a person's name. */
export function reviewerName(name: string | null | undefined): string | null {
    const trimmed = name?.trim() ?? "";
    return trimmed === "" || trimmed.includes("@") ? null : trimmed;
}

/** «جزئیات»: the reviewer by name and every milestone date. */
function DetailsCard({ row, locale }: { row: AdminReturnRequest; locale: Locale }) {
    const t = useTranslations("Returns");
    const dates: Array<[string, string | null]> = [
        ["requested", row.requested_at],
        ["decided", row.decided_at],
        ["received", row.received_at],
        ["refunded", row.refunded_at],
        ["cancelled", row.cancelled_at],
    ];
    return (
        <RecordCard title={t("detailsCard")}>
            <KeyValueList>
                {row.decided_by ? (
                    <KeyValue label={t("decidedBy")} value={reviewerName(row.decided_by.name) ?? t("shopAdmin")} />
                ) : null}
                {dates
                    .filter((entry): entry is [string, string] => entry[1] !== null)
                    .map(([key, value]) => (
                        <KeyValue key={key} label={t(`dates.${key}`)} value={formatDateTime(value, locale)} />
                    ))}
            </KeyValueList>
        </RecordCard>
    );
}

/**
 * The confirm for each decision: approve and receive take an optional note for the customer, reject
 * needs one (the customer sees why), and the refund states the amount and asks about restocking.
 */
function ReturnActionDialog({
    open,
    kind,
    row,
    label,
    estimate,
    onClose,
}: {
    open: boolean;
    kind: ReturnAction;
    row: AdminReturnRequest;
    label: string;
    estimate: number;
    onClose: () => void;
}) {
    const t = useTranslations("Returns");
    const locale = useLocale() as Locale;
    const action = useReturnAction();
    const [note, setNote] = useState("");
    const [restock, setRestock] = useState(true);
    const [noteError, setNoteError] = useState(false);
    const noteId = `return-${row.id}-${kind}-note`;

    const run = () => {
        if (kind === "reject" && note.trim().length < 3) {
            setNoteError(true);
            return;
        }
        action.mutate(
            { id: row.id, action: kind, note: note.trim() || null, restock },
            {
                onSuccess: () => {
                    toast.add({ title: t(`done.${kind}`), timeout: 2500, data: { tone: "success" } });
                    onClose();
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("actionFailed"), timeout: 4000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            size="md"
            title={t(`confirm.${kind}.title`)}
            description={
                kind === "refund"
                    ? t("confirm.refund.body", { amount: formatMoney(estimate as MoneyMinor, locale) })
                    : t(`confirm.${kind}.body`)
            }
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        tone={kind === "reject" || kind === "refund" ? "danger" : undefined}
                        isLoading={action.isPending}
                        onClick={run}
                        data-testid="return-confirm"
                    >
                        {label}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                {kind === "refund" ? (
                    <SettingRow
                        htmlFor={`return-${row.id}-restock`}
                        label={t("restock")}
                        hint={t("restockHint")}
                        control={
                            <Switch
                                id={`return-${row.id}-restock`}
                                checked={restock}
                                onCheckedChange={(value) => setRestock(value === true)}
                            />
                        }
                    />
                ) : (
                    <Field
                        label={kind === "reject" ? t("noteDecision") : t("noteOptional")}
                        htmlFor={noteId}
                        required={kind === "reject"}
                        error={noteError ? t("noteRequired") : undefined}
                    >
                        <Textarea
                            id={noteId}
                            value={note}
                            rows={3}
                            maxLength={1000}
                            aria-invalid={noteError || undefined}
                            onChange={(event) => {
                                setNote(event.target.value);
                                if (noteError) setNoteError(false);
                            }}
                        />
                    </Field>
                )}
            </div>
        </Dialog>
    );
}
