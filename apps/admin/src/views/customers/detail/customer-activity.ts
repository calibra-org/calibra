import type { Locale } from "@raayti/shared/i18n";

import type { ActivityItem } from "#/lib/activity/activity";
import { formatMoney, formatOrderNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import type { AdminCustomerTimelineEntry, MoneyMinor } from "#/lib/types";

/** The words the mapper needs, resolved by the caller from `Customers.detail.activity`. */
export interface CustomerActivityCopy {
    order: (values: { number: string; total: string }) => string;
    orderStatus: (status: string) => string;
    note: string;
    status: (to: string) => string;
    statusName: (status: string) => string;
    reason: (reason: string) => string;
    marketing: (values: { channel: string; on: boolean }) => string;
    impersonation: string;
}

/** A timeline row's stable id: its kind plus the record it points at, else its time. */
function rowId(row: AdminCustomerTimelineEntry, index: number): string {
    const p = row.payload;
    const ref = p.order_id ?? p.note_id ?? p.event_id;
    return ref === undefined || ref === null ? `${row.kind}:${row.occurredAt}:${index}` : `${row.kind}:${String(ref)}`;
}

/**
 * The customer timeline as feed items (`docs/detail-pages.md` §1.9): orders link to the order, notes
 * are deletable, status and consent changes read as sentences. Actors are «مدیر فروشگاه» (an owner),
 * the customer, or the system; an email is never shown as a person's name.
 */
export function customerActivity(
    rows: readonly AdminCustomerTimelineEntry[],
    copy: CustomerActivityCopy,
    locale: Locale,
): ActivityItem[] {
    return rows.map((row, index): ActivityItem => {
        const p = row.payload;
        const id = rowId(row, index);
        const admin = row.actor === null ? null : ({ kind: "user" } as const);
        switch (row.kind) {
            case "order": {
                const raw = Number(p.number ?? p.order_id);
                const number = Number.isFinite(raw) ? formatOrderNumber(raw, locale) : String(p.number ?? "");
                const total = formatMoney(Number(p.grand_total_minor ?? 0) as MoneyMinor, locale);
                const status = typeof p.status === "string" ? p.status : "";
                return {
                    id,
                    at: row.occurredAt,
                    actor: { kind: "customer" },
                    kind: "order",
                    title: copy.order({ number, total }),
                    body: status === "" ? undefined : copy.orderStatus(status),
                    href:
                        p.order_id === undefined || p.order_id === null
                            ? undefined
                            : routes.orders.detail.generate({ id: String(p.order_id) }),
                    tone: "info",
                };
            }
            case "note":
                return {
                    id,
                    at: row.occurredAt,
                    actor: admin ?? { kind: "user" },
                    kind: "note",
                    title: copy.note,
                    body: String(p.body ?? ""),
                    deletable: p.note_id !== undefined && p.note_id !== null,
                };
            case "status": {
                const to = String(p.to ?? "");
                const reason = typeof p.reason === "string" && p.reason.trim() !== "" ? p.reason : null;
                return {
                    id,
                    at: row.occurredAt,
                    actor: admin ?? { kind: "system" },
                    kind: "status",
                    title: copy.status(copy.statusName(to)),
                    body: reason === null ? undefined : copy.reason(reason),
                    tone: to === "suspended" ? "danger" : "success",
                };
            }
            case "marketing":
                return {
                    id,
                    at: row.occurredAt,
                    actor: admin ?? { kind: "customer" },
                    kind: "marketing",
                    title: copy.marketing({ channel: String(p.channel ?? ""), on: p.opt_in === true }),
                };
            default:
                return {
                    id,
                    at: row.occurredAt,
                    actor: admin ?? { kind: "system" },
                    kind: row.kind,
                    title: copy.impersonation,
                    tone: "warning",
                };
        }
    });
}

/** The note id behind a deletable note row (`note:<id>`), or `null`. */
export function noteIdOf(item: Pick<ActivityItem, "id" | "kind">): number | null {
    if (item.kind !== "note") return null;
    const match = /^note:(\d+)$/.exec(String(item.id));
    return match === null ? null : Number(match[1]);
}
