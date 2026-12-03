"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Activity, Banknote, MessageSquare, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { EmptyState } from "#/components/empty-state";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { Button } from "#/components/ui/button";
import { Separator } from "#/components/ui/separator";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatDateTime, formatMoney } from "#/lib/format";
import { useAddOrderNote, useOrderNotes, useOrderRefunds } from "#/lib/queries/orders";
import type { AdminOrder, OrderStatus } from "#/lib/types";
import { cn } from "#/lib/utils";

interface TimelineCardProps {
    order: AdminOrder;
    locale: Locale;
}

type TimelineEntry =
    | { kind: "status"; id: string; at: string; to: OrderStatus; reason: string | null }
    | { kind: "note"; id: string; at: string; body: string; visibility: "internal" | "customer" }
    | { kind: "refund"; id: string; at: string; number: number; amount: number; reason: string | null };

/**
 * Unified order timeline. Merges status history + notes + refunds into a single feed so the
 * operator stops hunting across tabs. Newest first. The compose box at the top posts a new note;
 * the visibility toggle decides whether it is internal or sent to the customer.
 */
export function TimelineCard({ order, locale }: TimelineCardProps) {
    const t = useTranslations("Orders.detail.timeline");
    const tStatus = useTranslations("OrderStatus");
    const { data: notesData } = useOrderNotes(order.id);
    const { data: refundsData } = useOrderRefunds(order.id);
    const addNote = useAddOrderNote();

    const [body, setBody] = useState("");
    const [internal, setInternal] = useState(true);

    const entries = useMemo<TimelineEntry[]>(() => {
        const out: TimelineEntry[] = [];
        for (const h of order.history) {
            out.push({ kind: "status", id: `status-${h.id}`, at: h.occurredAt, to: h.toStatus, reason: h.reason });
        }
        for (const note of notesData?.data ?? []) {
            out.push({
                kind: "note",
                id: `note-${note.id}`,
                at: note.created_at,
                body: note.body,
                visibility: note.visibility,
            });
        }
        for (const refund of refundsData?.data ?? []) {
            out.push({
                kind: "refund",
                id: `refund-${refund.id}`,
                at: refund.processed_at ?? new Date().toISOString(),
                number: refund.refund_number,
                amount: refund.amount_minor,
                reason: refund.reason,
            });
        }
        out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        return out;
    }, [order.history, notesData?.data, refundsData?.data]);

    const submit = async () => {
        const trimmed = body.trim();
        if (trimmed.length === 0) return;
        try {
            await addNote.mutateAsync({
                order_id: order.id,
                body: trimmed,
                visibility: internal ? "internal" : "customer",
                send_email: !internal,
            });
            setBody("");
        } catch {
            toast.add({ title: t("send"), timeout: 3500, data: { tone: "error" } });
        }
    };

    return (
        <div className="flex flex-col gap-4">
            <p className="text-muted-foreground text-meta">{t("subtitle")}</p>
            <div className="flex flex-col gap-2">
                <Textarea
                    rows={2}
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    placeholder={t("addNotePlaceholder")}
                    data-detail-action="note-body"
                />
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-ui">
                        <Switch
                            checked={!internal}
                            onCheckedChange={(value) => setInternal(!(value === true))}
                            aria-label={internal ? t("internal") : t("customer")}
                        />
                        <span>{internal ? t("internal") : t("customer")}</span>
                    </div>
                    <Button size="sm" onClick={submit} disabled={addNote.isPending || body.trim().length === 0}>
                        {t("send")}
                    </Button>
                </div>
            </div>

            <Separator />

            {entries.length === 0 ? (
                <EmptyState illustration="activity" title={t("empty")} />
            ) : (
                <ol className="flex flex-col gap-3">
                    {entries.map((entry) => (
                        <TimelineRow key={entry.id} entry={entry} locale={locale} tStatus={tStatus} t={t} />
                    ))}
                </ol>
            )}
        </div>
    );
}

/**
 * System-written status reasons are stored as English sentences; the known ones map to a
 * `systemReason.*` key so they render in the active locale. Anything else is operator-typed and
 * shows verbatim.
 */
const SYSTEM_REASON_KEYS: Record<string, string> = {
    "Order created": "orderCreated",
};

function reasonLabel(reason: string, t: ReturnType<typeof useTranslations>): string {
    const key = SYSTEM_REASON_KEYS[reason];
    return key === undefined ? reason : t(`systemReason.${key}` as never);
}

interface TimelineRowProps {
    entry: TimelineEntry;
    locale: Locale;
    tStatus: ReturnType<typeof useTranslations>;
    t: ReturnType<typeof useTranslations>;
}

function TimelineRow({ entry, locale, tStatus, t }: TimelineRowProps) {
    return (
        <li className="flex items-start gap-3">
            <span
                className={cn(
                    "mt-1 grid size-7 shrink-0 place-items-center rounded-full",
                    entry.kind === "status" && "bg-info-subtle text-info",
                    entry.kind === "note" && "bg-muted text-muted-foreground",
                    entry.kind === "refund" && "bg-danger-subtle text-danger",
                )}
                aria-hidden="true"
            >
                {entry.kind === "status" && <Activity className="size-3.5" />}
                {entry.kind === "note" && <MessageSquare className="size-3.5" />}
                {entry.kind === "refund" && <RotateCcw className="size-3.5" />}
            </span>
            <div className="flex flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2 text-ui">
                    {entry.kind === "status" && (
                        <>
                            <span>{t("statusChange", { status: tStatus(entry.to) })}</span>
                            <OrderStatusBadge status={entry.to} />
                        </>
                    )}
                    {entry.kind === "note" && (
                        <span className="font-medium text-muted-foreground text-meta">
                            {entry.visibility === "customer" ? t("customerNote") : t("internalNote")}
                        </span>
                    )}
                    {entry.kind === "refund" && (
                        <span className="flex items-center gap-2">
                            <Banknote className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            {t("refundEntry", { number: entry.number, amount: formatMoney(entry.amount, locale) })}
                        </span>
                    )}
                    <span className="text-muted-foreground text-meta">{formatDateTime(entry.at, locale)}</span>
                </div>
                {entry.kind === "note" && <p className="text-ui">{entry.body}</p>}
                {entry.kind === "status" && entry.reason !== null && (
                    <p className="text-muted-foreground text-meta">{reasonLabel(entry.reason, t)}</p>
                )}
                {entry.kind === "refund" && entry.reason !== null && (
                    <p className="text-muted-foreground text-meta">{entry.reason}</p>
                )}
            </div>
        </li>
    );
}
