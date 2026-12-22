"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useMemo } from "react";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { PaymentStatusBadge } from "#/components/PaymentStatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { SheetClose, SheetCloseFallback, SheetTitle } from "#/components/ui/sheet";
import { ChevronLeft, ChevronRight, ExternalLink, TriangleAlert, X } from "#/icons";
import { formatDateTime, formatMoney, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { useOrder } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetNotFound, useIsTopSheet, useSheetScrollMemory } from "#/lib/sheets";
import type { AdminOrder } from "#/lib/types";

import { orderPreviewSheet } from "./order-preview-sheet-definition";
import { useOrderPreviewRows } from "./preview-rows";
import { PreviewBodySkeleton, PreviewFooter, PreviewSections, PreviewSkeleton } from "./preview/sections";

/**
 * Content of the `orders.preview` stacked sheet (`?sheets=orders.preview~<id>`): a dense quick view
 * of one order. The list row (when the list is on screen) paints the header instantly; the full
 * detail from `useOrder` fills the stacked sections (customer, items + money, payment, shipping,
 * status history) and the footer (status change + quick actions).
 *
 * Arrow buttons and ←/→ step through the list's neighbouring rows by swapping this layer's entity
 * with a history *replace*, so Back leaves the preview instead of replaying every row visited.
 */
export function QuickPreviewDrawer(): ReactNode {
    const t = useTranslations("Orders.list.preview");
    const locale = useLocale() as Locale;
    const validId = orderPreviewSheet.useParams()?.id ?? 0;
    const fullQuery = useOrder(validId);
    const rows = useOrderPreviewRows();
    const openPreview = orderPreviewSheet.useOpen();
    const isTopLayer = useIsTopSheet();
    const scrollMemory = useSheetScrollMemory<HTMLDivElement>();

    const row = useMemo(() => rows.find((candidate) => candidate.id === validId) ?? null, [rows, validId]);
    const index = row === null ? -1 : rows.indexOf(row);
    const canNavigate = { prev: index > 0, next: index !== -1 && index < rows.length - 1 };
    const onNavigate = useCallback(
        (direction: "prev" | "next") => {
            if (index === -1) return;
            const target = rows[direction === "prev" ? index - 1 : index + 1];
            if (target === undefined) return;
            openPreview({ id: target.id }, { mode: "replace" });
        },
        [index, rows, openPreview],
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
    const view = detail ?? row;

    if (fullQuery.isError && proxyErrorStatus(fullQuery.error) === 404) return <SheetNotFound />;
    if (view === null) {
        return (
            <>
                {fullQuery.isError ? <PreviewError onRetry={() => void fullQuery.refetch()} standalone /> : <PreviewSkeleton />}
                <SheetCloseFallback />
            </>
        );
    }

    return (
        <>
            <PreviewHeader
                order={view}
                locale={locale}
                canNavigate={canNavigate}
                onNavigate={onNavigate}
                labels={{ previous: t("previous"), next: t("next"), close: t("close"), openFull: t("openFull") }}
            />
            <div ref={scrollMemory} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                {detail !== null ? (
                    <PreviewSections order={detail} locale={locale} />
                ) : fullQuery.isError ? (
                    <PreviewError onRetry={() => void fullQuery.refetch()} />
                ) : (
                    <PreviewBodySkeleton />
                )}
            </div>
            {detail !== null && <PreviewFooter order={detail} />}
        </>
    );
}

interface PreviewHeaderProps {
    order: AdminOrder;
    locale: Locale;
    canNavigate: { prev: boolean; next: boolean };
    onNavigate: (direction: "prev" | "next") => void;
    labels: { previous: string; next: string; close: string; openFull: string };
}

/**
 * Order number + status on the first line with the row navigation, open-full-page and close
 * controls grouped at the end; the total and the created time (relative, absolute on hover and in
 * muted text) on the second.
 */
function PreviewHeader({ order, locale, canNavigate, onNavigate, labels }: PreviewHeaderProps) {
    const absolute = formatDateTime(order.createdAt, locale);
    return (
        <header className="flex shrink-0 flex-col gap-1.5 border-border border-b px-5 pt-4 pb-3.5">
            <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                    <SheetBackButton />
                    <SheetTitle render={<span />} className="font-semibold text-heading tabular-nums leading-none">
                        #{formatOrderNumber(order.orderNumber, locale)}
                    </SheetTitle>
                    <OrderStatusBadge status={order.status} />
                    <PaymentStatusBadge status={order.paymentStatus} variant="short" />
                </div>
                <div className="-me-1.5 flex shrink-0 items-center">
                    {/**
                     * "Previous" points against reading direction — left in LTR, right in RTL — and
                     * "Next" mirrors it, so the arrow always reads as "the row above / below".
                     */}
                    <IconButton
                        variant="ghost"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the first order of the list
                        disabled={!canNavigate.prev}
                        onClick={() => onNavigate("prev")}
                        aria-label={labels.previous}
                    >
                        <ChevronLeft className="size-4 rtl:hidden" aria-hidden="true" />
                        <ChevronRight className="hidden size-4 rtl:inline" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        variant="ghost"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the last order of the list
                        disabled={!canNavigate.next}
                        onClick={() => onNavigate("next")}
                        aria-label={labels.next}
                    >
                        <ChevronRight className="size-4 rtl:hidden" aria-hidden="true" />
                        <ChevronLeft className="hidden size-4 rtl:inline" aria-hidden="true" />
                    </IconButton>
                    <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
                    <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label={labels.openFull}
                        render={<Link href={routes.orders.detail.generate({ id: order.id }) as never} />}
                    >
                        <ExternalLink className="size-4" aria-hidden="true" />
                    </IconButton>
                    <SheetClose
                        render={(props) => (
                            <IconButton {...props} variant="ghost" size="sm" aria-label={labels.close}>
                                <X className="size-4" aria-hidden="true" />
                            </IconButton>
                        )}
                    />
                </div>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ui">
                <span className="font-semibold tabular-nums">{formatMoney(order.grandTotal, locale)}</span>
                <span aria-hidden="true" className="text-muted-foreground">
                    ·
                </span>
                <time dateTime={order.createdAt} title={absolute} className="text-muted-foreground">
                    {formatRelativeTime(order.createdAt, locale)}
                </time>
                <span className="text-faint text-meta tabular-nums">{absolute}</span>
            </div>
        </header>
    );
}

/** Load failure: a short message and a retry, centred in the sheet body (or the whole sheet). */
function PreviewError({ onRetry, standalone = false }: { onRetry: () => void; standalone?: boolean }) {
    const t = useTranslations("Orders.list.preview");
    return (
        <div className={standalone ? "flex flex-1 items-center justify-center p-6" : "flex justify-center px-5 py-10"}>
            <div className="flex max-w-xs flex-col items-center gap-3 text-center">
                <TriangleAlert className="size-5 text-warning" aria-hidden="true" />
                <p className="text-muted-foreground text-ui">{t("loadError")}</p>
                <Button variant="outline" size="sm" onClick={onRetry}>
                    {t("retry")}
                </Button>
            </div>
        </div>
    );
}
