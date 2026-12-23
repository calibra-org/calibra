"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { ActivityFeed, type ActivityFilter } from "#/components/record/activity-feed";
import { RecordCard } from "#/components/record/record-card";
import { providerName } from "#/components/ui/provider-logo";
import type { ActivityItem } from "#/lib/activity/activity";
import { orderReason } from "#/lib/activity/order-reasons";
import { toRecordActor } from "#/lib/adapters/orders";
import { formatMoney, formatOrderNumber } from "#/lib/format";
import {
    type OrderMessageRow,
    type OrderNoteRow,
    type OrderRefundRow,
    type OrderReturnRow,
    useAddOrderNote,
    useDeleteOrderNote,
    useOrderMessages,
    useOrderNotes,
    useOrderRefunds,
    useOrderReturns,
} from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import type { AdminOrder, AdminOrderStatusHistoryEntry, OrderStatus } from "#/lib/types";

import { type LooseT, refundReasonText } from "../shared/order-labels";

const STATUS_TONE: Record<OrderStatus, NonNullable<ActivityItem["tone"]>> = {
    draft: "neutral",
    pending: "warning",
    on_hold: "warning",
    processing: "info",
    completed: "success",
    cancelled: "neutral",
    refunded: "danger",
    failed: "danger",
};

const MESSAGE_TYPES = new Set([
    "order_placed",
    "order_paid",
    "order_shipped",
    "order_cancelled",
    "order_refunded",
    "owner_new_order",
    "return_requested",
    "return_approved",
    "return_rejected",
]);

/** Shipments without a history row of their own (cash on delivery ships before its status moves). */
function shipmentHasHistory(history: AdminOrderStatusHistoryEntry[], shippedAt: string): boolean {
    const at = new Date(shippedAt).getTime();
    return history.some(
        (row) =>
            row.reason !== null &&
            /^(Shipped — |Marked shipped)/.test(row.reason) &&
            Math.abs(new Date(row.occurredAt).getTime() - at) < 5 * 60_000,
    );
}

interface Sources {
    notes: OrderNoteRow[];
    refunds: OrderRefundRow[];
    messages: OrderMessageRow[];
    returns: OrderReturnRow[];
}

/**
 * «فعالیت» (`docs/detail-pages.md` §3.3 (6)): the order's history as one feed, newest first: status
 * changes (with who and why, reason codes as sentences), notes, the SMS / email the customer was sent,
 * refunds, the shipment and any returns. The composer writes an internal note or a message the
 * customer sees; notes can be deleted from their own row.
 */
export function ActivityCard({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record.activity");
    const tStatus = useTranslations("OrderStatus");
    const tReason = useTranslations("Orders.record.reasons");
    const locale = useLocale() as Locale;
    const notes = useOrderNotes(order.id);
    const refunds = useOrderRefunds(order.id);
    const messages = useOrderMessages(order.id);
    const returns = useOrderReturns(order.id);
    const addNote = useAddOrderNote();
    const deleteNote = useDeleteOrderNote();

    const sources: Sources = {
        notes: notes.data?.data ?? [],
        refunds: refunds.data?.data ?? [],
        messages: messages.data?.data ?? [],
        returns: returns.data?.data ?? [],
    };

    const items = useMemo<ActivityItem[]>(() => {
        const out: ActivityItem[] = [];
        for (const row of order.history) {
            const personal = row.actor.kind !== "system";
            const reason = orderReason(row.reason, personal);
            let body: string | undefined;
            if (reason?.kind === "known") {
                const gateway =
                    reason.values.gateway === undefined
                        ? ""
                        : (providerName(reason.values.gateway, locale) ?? reason.values.gateway);
                body = (tReason as unknown as LooseT)(reason.key, {
                    gateway,
                    code: reason.values.code ?? "",
                    number: reason.values.number === undefined ? "" : formatOrderNumber(Number(reason.values.number), locale),
                });
            } else if (reason?.kind === "text") body = reason.text;
            out.push({
                id: `status-${row.id}`,
                at: row.occurredAt,
                actor: { kind: row.actor.kind, name: row.actor.name },
                kind: "status",
                title:
                    row.fromStatus === null
                        ? t("placed", { status: tStatus(row.toStatus) })
                        : t("status", { status: tStatus(row.toStatus) }),
                body: reason?.kind === "unknown" ? <span title={reason.code}>{t("systemEvent")}</span> : body,
                tone: STATUS_TONE[row.toStatus],
            });
        }
        for (const note of sources.notes) {
            /** The refund is its own row; older APIs wrote an English note beside it (and send no `source`). */
            if (note.source === "refund_service" || /^Refund #\d+ for \d+ /.test(note.body)) continue;
            out.push({
                id: `note-${note.id}`,
                at: note.created_at,
                actor: toRecordActor(note.actor, note.author_user_id),
                kind: "note",
                title: note.visibility === "customer" ? t("noteCustomer") : t("noteInternal"),
                body: note.body,
                tone: note.visibility === "customer" ? "info" : "neutral",
                deletable: true,
            });
        }
        for (const message of sources.messages) {
            const type = MESSAGE_TYPES.has(message.type) ? message.type : "other";
            const channel = message.channel === "sms" ? t("channelSms") : t("channelEmail");
            const failed = message.status === "failed";
            out.push({
                id: `message-${message.id}`,
                at: message.sent_at ?? message.created_at ?? new Date(0).toISOString(),
                actor: { kind: "system" },
                kind: "message",
                title: (t as unknown as LooseT)(`messages.${type}`, { channel }),
                body: t.has(`messageStatus.${message.status}` as never)
                    ? t(`messageStatus.${message.status}` as never)
                    : undefined,
                tone: failed ? "danger" : "neutral",
            });
        }
        for (const refund of sources.refunds) {
            out.push({
                id: `refund-${refund.id}`,
                at: refund.processed_at ?? new Date(0).toISOString(),
                actor: toRecordActor(refund.refunded_by, refund.refunded_by_user_id),
                kind: "refund",
                title: t("refund", {
                    number: formatOrderNumber(refund.refund_number, locale),
                    amount: formatMoney(refund.amount_minor, locale),
                }),
                body: refundReasonText(refund.reason, tReason as unknown as LooseT, locale),
                tone: "danger",
            });
        }
        const shippedAt = order.shippingInfo?.shippedAt;
        if (shippedAt && !shipmentHasHistory(order.history, shippedAt)) {
            const code = order.shippingInfo?.trackingNumber;
            out.push({
                id: "shipment",
                at: shippedAt,
                actor: { kind: "user" },
                kind: "shipment",
                title: code ? t("shippedWithCode", { code }) : t("shipped"),
                tone: "info",
            });
        }
        for (const request of sources.returns) {
            out.push({
                id: `return-${request.id}`,
                at: request.requested_at ?? new Date(0).toISOString(),
                actor: { kind: "customer" },
                kind: "return",
                title: t("return", { number: formatOrderNumber(request.return_number, locale) }),
                href: routes.returns.detail.generate({ id: request.id }),
                tone: "warning",
            });
        }
        return out;
    }, [
        order.history,
        order.shippingInfo,
        sources.notes,
        sources.refunds,
        sources.messages,
        sources.returns,
        locale,
        t,
        tStatus,
        tReason,
    ]);

    const filters: ActivityFilter[] = [
        { value: "all", label: t("filters.all"), match: () => true },
        { value: "notes", label: t("filters.notes"), match: (item) => item.kind === "note" },
        { value: "events", label: t("filters.events"), match: (item) => item.kind !== "note" },
    ];

    return (
        <RecordCard title={t("title")} id="order-activity">
            <ActivityFeed
                items={items}
                isLoading={notes.isPending}
                filters={filters}
                emptyText={t("empty")}
                composer={
                    order.isSample === true
                        ? undefined
                        : {
                              label: t("composerLabel"),
                              placeholder: t("composerPlaceholder"),
                              segments: [
                                  { value: "internal", label: t("internal") },
                                  { value: "customer", label: t("customer") },
                              ],
                              onSubmit: (text, segment) =>
                                  addNote.mutateAsync({
                                      order_id: order.id,
                                      body: text,
                                      visibility: segment === "customer" ? "customer" : "internal",
                                      send_email: segment === "customer",
                                  }),
                          }
                }
                onDelete={
                    order.isSample === true
                        ? undefined
                        : (item) => {
                              const id = Number(String(item.id).replace("note-", ""));
                              return deleteNote.mutateAsync({ order_id: order.id, note_id: id });
                          }
                }
            />
        </RecordCard>
    );
}
