"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo } from "react";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { IconButton } from "#/components/ui/button";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Separator } from "#/components/ui/separator";
import { SheetClose, SheetTitle } from "#/components/ui/sheet";
import { Skeleton } from "#/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { toast } from "#/components/ui/toast";
import { ChevronLeft, ChevronRight, Copy, ExternalLink, X } from "#/icons";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOrder, useUpdateOrderStatus } from "#/lib/queries/orders";
import { useOpenSheet, useSheetEntity, useSheetLayer, useSheetStack } from "#/lib/sheets";
import type { AdminOrder, AdminOrderStatusHistoryEntry, OrderStatus } from "#/lib/types";
import { AddressLocality, LtrValue } from "#/views/orders/shared/address-parts";

import { legalNextStatuses } from "../shared/status-machine";

import { useOrderPreviewRows } from "./preview-rows";

/**
 * Content of the `orders.preview` stacked sheet (`?sheets=orders.preview~<id>`). Loads the full
 * detail through `useOrder` so the tabs (items, addresses, payment, timeline) render against the
 * canonical envelope; the list row (when the list is on screen) is the instant placeholder. Status
 * changes go through the optimistic mutation and reflect in the badge before the network resolves.
 *
 * Arrow buttons and ←/→ step through the list's neighbouring rows by swapping this layer's entity
 * with a history *replace*, so Back leaves the preview instead of replaying every row visited.
 */
export function QuickPreviewDrawer() {
    const t = useTranslations("Orders.list.preview");
    const detailT = useTranslations("Orders.detail");
    const tStatus = useTranslations("OrderStatus");
    const locale = useLocale() as Locale;
    const orderId = Number(useSheetEntity());
    const validId = Number.isFinite(orderId) && orderId > 0 ? orderId : 0;
    const fullQuery = useOrder(validId);
    const rows = useOrderPreviewRows();
    const openSheet = useOpenSheet();
    const layer = useSheetLayer();
    const [stack] = useSheetStack();
    const isTopLayer = layer !== null && layer.depth >= 0 && layer.depth === stack.length - 1;

    const order = useMemo(() => rows.find((row) => row.id === validId) ?? null, [rows, validId]);
    const index = order === null ? -1 : rows.indexOf(order);
    const canNavigate = { prev: index > 0, next: index !== -1 && index < rows.length - 1 };
    const onNavigate = useCallback(
        (direction: "prev" | "next") => {
            if (index === -1) return;
            const target = rows[direction === "prev" ? index - 1 : index + 1];
            if (target === undefined) return;
            openSheet("orders.preview", String(target.id), { replace: true });
        },
        [index, rows, openSheet],
    );

    useEffect(() => {
        /** Only the top layer listens — a sheet stacked above the preview owns the arrow keys. */
        if (!isTopLayer) return;
        const handler = (event: KeyboardEvent) => {
            if (
                event.target instanceof HTMLElement &&
                event.target.closest(
                    'input, textarea, [contenteditable="true"], [role="tablist"], [role="listbox"], [role="menu"]',
                ) !== null
            ) {
                return;
            }
            if (event.key === "ArrowLeft") onNavigate(locale === "fa" ? "next" : "prev");
            if (event.key === "ArrowRight") onNavigate(locale === "fa" ? "prev" : "next");
        };
        /**
         * Capture phase: the Base UI dialog popup stops keydown propagation, so a bubbling window
         * listener never hears the arrows. Composite widgets that own ←/→ (tabs, listboxes, menus) are
         * skipped above so their own keyboard navigation keeps working.
         */
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [isTopLayer, onNavigate, locale]);

    const detail = fullQuery.data ?? null;
    const view = detail ?? order;

    return (
        <>
            {view === null ? (
                <div className="flex flex-col gap-3 p-6">
                    <Skeleton className="h-6 w-40" />
                    <Skeleton className="h-32 w-full" />
                </div>
            ) : (
                <>
                    <header className="flex flex-col gap-3 border-border border-b bg-card px-6 pt-5 pb-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <SheetTitle render={<span />} className="font-semibold text-xl tabular-nums">
                                        #{formatOrderNumber(view.orderNumber, locale)}
                                    </SheetTitle>
                                    <OrderStatusBadge status={view.status} />
                                </div>
                                <p className="text-muted-foreground text-xs">
                                    {t("subtitle", {
                                        date: formatDateTime(view.createdAt, locale),
                                        total: formatMoney(view.grandTotal, locale),
                                    })}
                                </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                {/**
                                 * "Previous" points against reading direction — left in LTR,
                                 * right in RTL — so the Farsi shopper reads the arrow as
                                 * "back to the row that was further along the page", not the
                                 * inverse. "Next" mirrors it.
                                 */}
                                <IconButton
                                    variant="ghost"
                                    size="sm"
                                    disabled={!canNavigate.prev}
                                    onClick={() => onNavigate("prev")}
                                    aria-label={t("previous")}
                                >
                                    <ChevronLeft className="size-4 rtl:hidden" aria-hidden="true" />
                                    <ChevronRight className="hidden size-4 rtl:inline" aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                    variant="ghost"
                                    size="sm"
                                    disabled={!canNavigate.next}
                                    onClick={() => onNavigate("next")}
                                    aria-label={t("next")}
                                >
                                    <ChevronRight className="size-4 rtl:hidden" aria-hidden="true" />
                                    <ChevronLeft className="hidden size-4 rtl:inline" aria-hidden="true" />
                                </IconButton>
                                <SheetClose
                                    render={(props) => (
                                        <IconButton {...props} variant="ghost" size="sm" aria-label={t("close")}>
                                            <X className="size-4" aria-hidden="true" />
                                        </IconButton>
                                    )}
                                />
                            </div>
                        </div>
                        <Link
                            href={`/orders/${view.id}` as never}
                            className="inline-flex w-fit items-center gap-1 text-primary text-xs hover:underline"
                        >
                            <ExternalLink className="size-3" aria-hidden="true" />
                            {t("openFull")}
                        </Link>
                    </header>

                    <Tabs defaultValue="items" className="flex min-h-0 flex-1 flex-col">
                        <TabsList className="h-10 shrink-0 gap-6 border-border border-b bg-transparent px-6">
                            <TabsTrigger value="items" className="px-0">
                                {t("tabs.items")}
                            </TabsTrigger>
                            <TabsTrigger value="addresses" className="px-0">
                                {t("tabs.addresses")}
                            </TabsTrigger>
                            <TabsTrigger value="payment" className="px-0">
                                {t("tabs.payment")}
                            </TabsTrigger>
                            <TabsTrigger value="timeline" className="px-0">
                                {t("tabs.timeline")}
                            </TabsTrigger>
                        </TabsList>

                        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm">
                            <TabsContent value="items" className="flex flex-col gap-2">
                                {view.lineItems.length === 0 ? (
                                    <p className="text-muted-foreground">{t("noItems")}</p>
                                ) : (
                                    view.lineItems.map((line) => (
                                        <div
                                            key={line.id}
                                            className="flex items-start justify-between gap-3 rounded-md border border-border/60 bg-muted/20 px-3 py-2.5"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate font-medium">
                                                    {line.name[locale] || `#${line.productId}`}
                                                </p>
                                                <p className="font-mono text-muted-foreground text-xs">
                                                    {line.sku || "—"} · ×{formatNumber(line.quantity, locale)}
                                                </p>
                                            </div>
                                            <p className="shrink-0 font-medium tabular-nums">{formatMoney(line.total, locale)}</p>
                                        </div>
                                    ))
                                )}
                            </TabsContent>

                            <TabsContent value="addresses" className="grid grid-cols-1 gap-4">
                                <AddressBlock title={detailT("billing")} address={view.billingAddress} />
                                <AddressBlock title={detailT("shipping")} address={view.shippingAddress} />
                            </TabsContent>

                            <TabsContent value="payment" className="flex flex-col gap-2">
                                <KeyRow
                                    label={t("paymentMethod")}
                                    value={
                                        view.paymentMethodTitle[locale] ? (
                                            <span className="inline-flex items-center gap-1.5">
                                                <ProviderLogo
                                                    code={view.paymentMethodCode}
                                                    size="xs"
                                                    name={view.paymentMethodTitle[locale]}
                                                />
                                                {view.paymentMethodTitle[locale]}
                                            </span>
                                        ) : (
                                            "—"
                                        )
                                    }
                                />
                                <KeyRow
                                    label={t("paidAt")}
                                    value={view.paidAt !== null ? formatDateTime(view.paidAt, locale) : "—"}
                                />
                                <KeyRow
                                    label={t("completedAt")}
                                    value={view.completedAt !== null ? formatDateTime(view.completedAt, locale) : "—"}
                                />
                                {view.shippingInfo?.trackingNumber && (
                                    <KeyRow
                                        label={t("tracking")}
                                        value={
                                            <button
                                                type="button"
                                                className="inline-flex items-center gap-1 font-mono hover:underline"
                                                onClick={() => {
                                                    void navigator.clipboard?.writeText(view.shippingInfo?.trackingNumber ?? "");
                                                    toast.add({
                                                        title: t("trackingCopied"),
                                                        timeout: 2000,
                                                        data: { tone: "success" },
                                                    });
                                                }}
                                            >
                                                {view.shippingInfo.trackingNumber}
                                                <Copy className="size-3" aria-hidden="true" />
                                            </button>
                                        }
                                    />
                                )}
                            </TabsContent>

                            <TabsContent value="timeline" className="flex flex-col">
                                <Timeline entries={view.history} locale={locale} emptyLabel={t("noTimeline")} />
                            </TabsContent>
                        </div>
                    </Tabs>

                    <Separator />
                    <div className="flex items-center justify-between gap-3 border-border border-t px-6 py-4">
                        <span className="text-muted-foreground text-xs">{t("changeStatus")}</span>
                        <StatusFlyout
                            orderId={view.id}
                            current={view.status}
                            successMessage={t("statusUpdated")}
                            errorMessage={t("statusUpdateFailed")}
                            placeholder={t("changeStatus")}
                            labelFor={(status) => tStatus(status)}
                        />
                    </div>
                </>
            )}
        </>
    );
}

function KeyRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3 border-border/60 border-b py-2 last:border-0">
            <span className="text-muted-foreground text-xs">{label}</span>
            <span className="text-sm">{value}</span>
        </div>
    );
}

function AddressBlock({ title, address }: { title: string; address: AdminOrder["billingAddress"] }) {
    const locale = useLocale() as Locale;
    if (!address.firstName && !address.lastName && !address.addressLine1) {
        return (
            <section className="flex flex-col gap-1 rounded-md border border-border/60 bg-muted/20 p-3">
                <h4 className="text-muted-foreground text-xs">{title}</h4>
                <p className="text-muted-foreground text-sm">—</p>
            </section>
        );
    }
    return (
        <section className="flex flex-col gap-0.5 rounded-md border border-border/60 bg-muted/20 p-3">
            <h4 className="text-muted-foreground text-xs uppercase tracking-wide">{title}</h4>
            <p className="text-sm">
                {address.firstName} {address.lastName}
            </p>
            {address.company && <p className="text-muted-foreground text-xs">{address.company}</p>}
            <p className="text-sm">{address.addressLine1}</p>
            {address.addressLine2 && <p className="text-sm">{address.addressLine2}</p>}
            <p className="text-muted-foreground text-xs">
                <AddressLocality address={address} locale={locale} />
            </p>
            {address.phone && (
                <p className="text-muted-foreground text-xs">
                    <LtrValue>{address.phone}</LtrValue>
                </p>
            )}
        </section>
    );
}

interface TimelineProps {
    entries: AdminOrderStatusHistoryEntry[];
    locale: Locale;
    emptyLabel: string;
}

/**
 * Vertical status timeline. Each entry rendered as a dot anchored to a 1px connector running the
 * full height of the list — the connector reads as a continuous spine across both modes and stays
 * subtle enough that the status pills carry the visual hierarchy.
 */
function Timeline({ entries, locale, emptyLabel }: TimelineProps) {
    if (entries.length === 0) {
        return <p className="text-muted-foreground text-sm">{emptyLabel}</p>;
    }
    const ordered = entries.slice().reverse();
    return (
        <ol className="relative flex flex-col gap-4">
            <span aria-hidden="true" className="absolute start-[7px] top-1 bottom-1 w-px bg-border" />
            {ordered.map((entry) => (
                <li key={entry.id} className="relative flex items-start gap-3 ps-1">
                    <span
                        aria-hidden="true"
                        className="relative z-10 mt-1.5 size-3 shrink-0 rounded-full bg-primary ring-4 ring-card"
                    />
                    <div className="flex flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <OrderStatusBadge status={entry.toStatus} />
                            <span className="text-muted-foreground text-xs">{formatDateTime(entry.occurredAt, locale)}</span>
                        </div>
                        {entry.reason !== null && entry.reason.length > 0 && (
                            <p className="text-muted-foreground text-xs">{entry.reason}</p>
                        )}
                    </div>
                </li>
            ))}
        </ol>
    );
}

interface StatusFlyoutProps {
    orderId: number;
    current: OrderStatus;
    successMessage: string;
    errorMessage: string;
    placeholder: string;
    labelFor: (status: OrderStatus) => string;
}

/**
 * Smart status dropdown — only legal next transitions appear in the menu. The mutation is
 * optimistic; the cache flips immediately and rolls back on error. Used inside the quick preview
 * footer and from the detail page header.
 */
export function StatusFlyout({ orderId, current, successMessage, errorMessage, placeholder, labelFor }: StatusFlyoutProps) {
    const mutation = useUpdateOrderStatus();
    const targets = legalNextStatuses(current);
    if (targets.length === 0) {
        return <span className="text-muted-foreground text-xs">{labelFor(current)}</span>;
    }
    return (
        <Select
            value={current}
            onValueChange={(value) => {
                if (typeof value !== "string" || value === current) return;
                mutation.mutate(
                    { id: orderId, to_status: value as OrderStatus },
                    {
                        onSuccess: () => toast.add({ title: successMessage, timeout: 2000, data: { tone: "success" } }),
                        onError: () => toast.add({ title: errorMessage, timeout: 3500, data: { tone: "error" } }),
                    },
                );
            }}
        >
            <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue placeholder={placeholder}>
                    {(value) => (typeof value === "string" ? labelFor(value as OrderStatus) : placeholder)}
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={current}>{labelFor(current)}</SelectItem>
                {targets.map((status) => (
                    <SelectItem key={status} value={status}>
                        {labelFor(status)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
