import { CalendarDays, Package, RotateCcw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { AccountOrderDetail, ReturnRequest } from "#/lib/account-data";
import { snapshotLabels } from "#/lib/cart";
import type { PaginationMeta } from "#/lib/data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { AccountPage, ItemThumb, Panel, ReturnStatusBadge } from "../account/parts";
import { CancelReturnButton, ReturnForm, ReturnSteps } from "../account/returns";
import { Amount } from "../ui/amount";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { Notice } from "../ui/notice";
import { Pager } from "../ui/pager";
import { FOCUS_RING } from "../ui/styles";

/** The shopper's return requests, newest first: number, status, order, date, reason and item thumbnails. */
export function AccountReturnsView({
    page,
    returns,
}: {
    page: number;
    returns: { data: ReturnRequest[]; meta: PaginationMeta };
}) {
    const t = useTranslations("returns");
    const locale = useLocale();
    return (
        <AccountPage title={t("title")} subtitle={t("intro")}>
            {returns.data.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={RotateCcw}
                        title={t("empty")}
                        body={t("emptyBody")}
                        action={
                            <ButtonLink href={routes.account.orders.generate(undefined, { tab: "delivered" })} variant="outline">
                                {t("toDelivered")}
                            </ButtonLink>
                        }
                    />
                </div>
            ) : (
                <ul className="flex flex-col gap-3">
                    {returns.data.map((row) => (
                        <li key={row.id}>
                            <ShopLink
                                href={routes.account.return.generate({ id: row.id })}
                                className={cn(
                                    "block rounded-tile border border-divider bg-surface p-4 transition-shadow hover:shadow-card-hover",
                                    FOCUS_RING,
                                )}
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-body font-bold text-foreground">
                                        {t("number", { number: localDigits(row.return_number, locale) })}
                                    </span>
                                    <ReturnStatusBadge status={row.status} />
                                    <ChevronForward className="ms-auto text-muted-foreground" />
                                </div>
                                <p className="mt-1 text-body-sm text-muted-foreground">
                                    {[
                                        row.order_number
                                            ? t("forOrder", { number: localDigits(row.order_number, locale) })
                                            : null,
                                        formatDate(row.requested_at, locale),
                                        t(`reasons.${row.reason}`),
                                    ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </p>
                                <ul className="mt-3 flex gap-2 overflow-x-auto scrollbar-none">
                                    {row.items.map((item) => (
                                        <li key={item.id} className="shrink-0">
                                            <ItemThumb src={item.image_url} alt={item.name ?? ""} size={56} />
                                        </li>
                                    ))}
                                </ul>
                            </ShopLink>
                        </li>
                    ))}
                </ul>
            )}
            <Pager
                page={page}
                lastPage={returns.meta.lastPage}
                hrefFor={(next) => routes.account.returns.generate(undefined, { page: next })}
            />
        </AccountPage>
    );
}

/** One return request: progress, the shop's note, refund, items with estimates, reason, photos, dates. */
export function AccountReturnView({ row }: { row: ReturnRequest }) {
    const t = useTranslations("returns");
    const tb = useTranslations("bazaar.account");
    const locale = useLocale();
    const dates: Array<[string, string | null]> = [
        ["requestedOn", row.requested_at],
        ["decidedOn", row.decided_at],
        ["receivedOn", row.received_at],
        ["refundedOn", row.refunded_at],
        ["cancelledOn", row.cancelled_at],
    ];
    const title = t("number", { number: localDigits(row.return_number, locale) });
    return (
        <AccountPage
            title={title}
            subtitle={
                <ShopLink
                    href={routes.account.order.generate({ id: row.order_id })}
                    className="font-bold text-accent-ink hover:underline"
                >
                    {t("forOrder", { number: localDigits(row.order_number ?? row.order_id, locale) })}
                </ShopLink>
            }
        >
            <Panel bodyClassName="flex flex-col gap-4">
                <div className="flex items-center gap-2">
                    <ReturnStatusBadge status={row.status} />
                    {row.status === "requested" ? (
                        <span className="ms-auto">
                            <CancelReturnButton returnId={row.id} />
                        </span>
                    ) : null}
                </div>
                <ReturnSteps status={row.status} />
                {row.status === "approved" ? <Notice tone="info">{t("approvedHelp")}</Notice> : null}
                {row.admin_note ? (
                    <Notice tone={row.status === "rejected" ? "danger" : "neutral"} title={t("shopNote")}>
                        {row.admin_note}
                    </Notice>
                ) : null}
                {row.status === "refunded" && row.refund_amount !== null ? (
                    <Notice tone="success">
                        {t("refundedAmount")} <Amount value={row.refund_amount} className="font-bold" />
                    </Notice>
                ) : null}
            </Panel>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
                <Panel title={t("items")} icon={<Package aria-hidden="true" className="size-5 text-accent-ink" />}>
                    <ul className="-my-3 divide-y divide-divider">
                        {row.items.map((item) => (
                            <li key={item.id} className="flex items-center gap-3 py-3">
                                <ItemThumb src={item.image_url} alt={item.name ?? ""} />
                                <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 text-body font-medium text-foreground">{item.name}</p>
                                    <p className="text-body-sm text-muted-foreground">
                                        {t("qty", { qty: formatNumber(item.quantity, locale) })}
                                    </p>
                                </div>
                                <Amount value={item.refund_estimate} split className="text-body font-bold text-foreground" />
                            </li>
                        ))}
                    </ul>
                    <p className="mt-4 text-body-sm text-muted-foreground">{t("estimateHint")}</p>
                    <div className="mt-4 flex flex-col gap-1 border-t border-divider pt-4 text-body">
                        <p className="font-bold text-foreground">{t("reason")}</p>
                        <p className="text-muted-foreground">{t(`reasons.${row.reason}`)}</p>
                        {row.description ? (
                            <p className="leading-7 whitespace-pre-line text-foreground">{row.description}</p>
                        ) : null}
                    </div>
                    {row.photos.length > 0 ? (
                        <ul className="mt-4 flex flex-wrap gap-2" aria-label={tb("photos")}>
                            {row.photos.map((url) => (
                                <li key={url}>
                                    <a
                                        href={url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn(
                                            "block size-24 overflow-hidden rounded-card border border-divider",
                                            FOCUS_RING,
                                        )}
                                    >
                                        {/* oxlint-disable-next-line nextjs/no-img-element -- the shopper's own photo from the media bucket */}
                                        <img src={url} alt={t("photoAlt")} className="size-full object-cover" />
                                    </a>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </Panel>
                <Panel title={t("dates")} icon={<CalendarDays aria-hidden="true" className="size-5 text-accent-ink" />}>
                    <dl className="flex flex-col gap-2 text-body">
                        {dates
                            .filter(([, value]) => value)
                            .map(([key, value]) => (
                                <div key={key} className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">{t(key)}</dt>
                                    <dd className="font-medium text-foreground">{formatDate(value, locale)}</dd>
                                </div>
                            ))}
                    </dl>
                </Panel>
            </div>
        </AccountPage>
    );
}

/**
 * Request a return for a delivered order: the form while the API reports the order eligible (shop's
 * window, delivery date, units left), otherwise the reason it is closed and the way back.
 */
export function AccountReturnRequestView({ order }: { order: AccountOrderDetail }) {
    const t = useTranslations("returns");
    const ta = useTranslations("orderActions");
    const locale = useLocale();
    const eligibility = order.return_eligibility;
    const returnable = new Map(eligibility.lines.map((line) => [line.order_line_item_id, line.returnable_quantity]));
    const lines = (order.line_items ?? []).map((line) => ({
        id: line.id,
        name: line.name ?? "",
        imageUrl: line.image_url ?? null,
        attributes: snapshotLabels(line.attributes_snapshot).join(" · "),
        returnable: returnable.get(line.id) ?? 0,
    }));
    const subtitle = [
        t("forOrder", { number: localDigits(order.order_number, locale) }),
        eligibility.deadline && eligibility.eligible
            ? ta("returnUntil", { date: formatDate(eligibility.deadline, locale) })
            : null,
    ]
        .filter(Boolean)
        .join(" · ");
    return (
        <AccountPage title={t("requestTitle")} subtitle={subtitle}>
            <Panel>
                {eligibility.eligible ? (
                    <ReturnForm orderId={order.id} lines={lines} />
                ) : (
                    <Notice
                        tone="info"
                        action={
                            <ButtonLink href={routes.account.order.generate({ id: order.id })} variant="outline" size="sm">
                                {t("backToOrder")}
                            </ButtonLink>
                        }
                    >
                        {ta(`returnClosed.${eligibility.reason ?? "not_delivered"}`)}
                    </Notice>
                )}
            </Panel>
        </AccountPage>
    );
}
