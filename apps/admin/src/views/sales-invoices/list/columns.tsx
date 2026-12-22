"use client";

import type { Locale } from "@raayti/shared/i18n";

import { StatusBadge } from "#/components/StatusBadge";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import {
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellEntity,
    DataGridCellId,
    DataGridCellMoney,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";
import { Sparkles } from "#/icons";
import { formatPhone } from "#/lib/customer-display";
import { formatDateTime, formatOrderNumber } from "#/lib/format";
import type { SalesInvoiceSummary } from "#/lib/queries/sales-invoices";
import { routes } from "#/lib/routes";

import { buyerName, invoiceNumber, remainingText } from "../shared/invoice-display";
import { InvoiceSeenMark, InvoiceStatusBadges } from "../shared/invoice-status";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface InvoiceColumnContext {
    locale: Locale;
    /** Bound to `SalesInvoices`. */
    t: Translate;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    /** The page's clock, so the remaining time never shifts between two cells of one render. */
    now: number;
}

/** The buyer's phone, LTR inside the RTL row. */
export function BuyerPhone({ phone, locale }: { phone: string; locale: Locale }) {
    return (
        <bdi dir="ltr" className="tabular-nums">
            {formatPhone(phone, locale)}
        </bdi>
    );
}

/** The amount of time the customer has, or had: only a document that was sent and is not settled has one. */
export function deadlineOf(row: SalesInvoiceSummary, now: number, t: Translate, locale: Locale): string | null {
    if (row.state !== "open" && row.state !== "paying" && row.state !== "expired") return null;
    return remainingText(row.expires_at, now, t, locale);
}

/** «فاکتورها» columns (`docs/invoices.md` §6.2): number over kind, customer, amount, status, deadline, creator, date. */
export function buildInvoiceColumns(ctx: InvoiceColumnContext): ColumnDef<SalesInvoiceSummary>[] {
    const { t, locale } = ctx;
    const header =
        (columnId: string, label: string, canSort = true) =>
        () => (
            <DataTableColumnHeader
                columnId={columnId}
                title={label}
                canSort={canSort}
                sort={ctx.sort}
                onSort={ctx.onSort}
                onHide={columnId === "number" ? undefined : () => ctx.onHideColumn(columnId)}
                labels={ctx.sortLabels}
            />
        );
    return [
        {
            id: "number",
            header: header("number", t("list.columns.number")),
            size: 176,
            meta: { lines: 2 },
            enableHiding: false,
            cell: ({ row }) => {
                const doc = row.original;
                const number = invoiceNumber(doc);
                const proforma = doc.kind === "invoice" && doc.invoice_number !== null ? doc.proforma_number : null;
                return (
                    <DataGridCellId
                        value={number ?? t("noNumber")}
                        hash={number !== null}
                        locale={locale}
                        href={routes.salesInvoices.detail.generate({ id: doc.id })}
                        secondary={
                            proforma === null
                                ? t(`kind.${doc.kind}`)
                                : `${t("kind.invoice")} · ${t("title.proforma", { number: formatOrderNumber(proforma, locale) })}`
                        }
                    />
                );
            },
        },
        {
            id: "customer",
            header: header("customer", t("list.columns.customer"), false),
            size: 200,
            meta: { lines: 2 },
            enableSorting: false,
            cell: ({ row }) => {
                const { buyer } = row.original;
                const name = buyerName(buyer);
                if (name === null && buyer.phone === null) return <DataGridCellEmpty />;
                if (name === null && buyer.phone !== null) return <BuyerPhone phone={buyer.phone} locale={locale} />;
                return (
                    <DataGridCellEntity
                        anchor={false}
                        name={name}
                        secondary={buyer.phone === null ? undefined : <BuyerPhone phone={buyer.phone} locale={locale} />}
                    />
                );
            },
        },
        {
            id: "amount",
            header: header("grand_total", t("list.columns.amount")),
            size: 150,
            meta: { align: "end" },
            cell: ({ row }) => <DataGridCellMoney value={row.original.grand_total} locale={locale} anchor />,
        },
        {
            id: "status",
            header: header("status", t("list.columns.status"), false),
            size: 210,
            enableSorting: false,
            cell: ({ row }) => (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                    <InvoiceStatusBadges state={row.original.state} refunded={row.original.refunded} />
                    <InvoiceSeenMark view={row.original.view} locale={locale} />
                </span>
            ),
        },
        {
            id: "deadline",
            header: header("expires_at", t("list.columns.deadline")),
            size: 150,
            cell: ({ row }) => {
                const text = deadlineOf(row.original, ctx.now, t, locale);
                if (text === null || row.original.expires_at === null) return <DataGridCellEmpty />;
                return (
                    <time
                        dateTime={row.original.expires_at}
                        title={formatDateTime(row.original.expires_at, locale)}
                        className={
                            row.original.state === "expired"
                                ? "truncate text-muted-foreground text-ui"
                                : "truncate text-foreground text-ui"
                        }
                    >
                        {text}
                    </time>
                );
            },
        },
        {
            id: "creator",
            header: header("creator", t("list.columns.creator"), false),
            size: 170,
            enableSorting: false,
            cell: ({ row }) =>
                row.original.created_via === "mcp" ? (
                    <AiBadge label={t("aiDraft")} title={row.original.created_by?.name ?? undefined} />
                ) : (
                    <DataGridCellText value={row.original.created_by?.name ?? null} />
                ),
        },
        {
            id: "createdAt",
            header: header("created_at", t("list.columns.date")),
            size: 120,
            meta: { lines: 2 },
            cell: ({ row }) => <DataGridCellDate value={row.original.created_at} locale={locale} withTime />,
        },
    ];
}

/** «پیش‌نویس هوش مصنوعی»: the document was drafted by a member's AI app. */
export function AiBadge({ label, title }: { label: string; title?: string }) {
    return (
        <StatusBadge tone="neutral" dot={false} title={title}>
            <span className="inline-flex items-center gap-1">
                <Sparkles className="size-3.5" aria-hidden="true" />
                {label}
            </span>
        </StatusBadge>
    );
}
