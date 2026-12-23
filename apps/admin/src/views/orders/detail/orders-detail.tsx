"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentType, type ReactNode, type SVGProps, useEffect, useRef, useState } from "react";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { LeaveGuardBoundary, useLeaveGuardController } from "#/components/record/leave-guard";
import { calloutClass, NextStepCallout, RecordBanner } from "#/components/record/next-step";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { RemoveSamplesButton } from "#/components/samples/sample-notice";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import {
    AlertTriangle,
    Check,
    ChevronDown,
    Clock,
    Copy,
    FileText,
    HandCoins,
    Keyboard,
    Landmark,
    Lock,
    Mail,
    Package,
    Pencil,
    Quote,
    RotateCcw,
    ShieldAlert,
    Trash2,
    Truck,
    Undo2,
    Unlock,
    XCircle,
} from "#/icons";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { useDeleteOrder, useOrder, useResendConfirmation } from "#/lib/queries/orders";
import { useShippingCarriers } from "#/lib/queries/shipping";
import { routes } from "#/lib/routes";
import type { AdminOrder } from "#/lib/types";
import { orderPdfSheet } from "#/views/orders/pdf/sheet-definition";
import { useWarmOrderPdf } from "#/views/orders/pdf/use-warm-order-pdf";
import { useReportMenuItem } from "#/views/support/report-problem";

import {
    type HeaderPaymentPill,
    headerPaymentPill,
    type OrderActionId,
    orderActions,
    orderNextStep,
} from "../shared/order-actions";
import { paymentMethodName } from "../shared/order-labels";

import { ActivityCard } from "./activity-card";
import { AddressCard } from "./address-card";
import { CustomerCard } from "./customer-card";
import { DetailKeyboardHelp } from "./detail-keyboard-help";
import { DetailsCard, MetaFieldsCard, useChannelLabel } from "./details-card";
import { ItemsCard } from "./items-card";
import {
    CancelOrderDialog,
    carrierLabel,
    MarkPaidDialog,
    ShipOrderDialog,
    type StatusMove,
    StatusMoveDialog,
    UnlockOrderDialog,
} from "./order-dialogs";
import { PaymentCard } from "./payment-card";
import { RefundDialog } from "./refund-dialog";
import { ShippingCard } from "./shipping-card";
import { useItemsEditor } from "./use-items-editor";

interface OrdersDetailProps {
    id: number;
}

/**
 * The order record page (`docs/detail-pages.md` §3), archetype A. This shell only resolves which
 * order to show: the route skeleton while it loads, a not-found or load-error page, else
 * {@link OrderRecord}.
 */
export function OrdersDetail({ id }: OrdersDetailProps) {
    const t = useTranslations("Orders.record");
    const { data: order, isPending, error, refetch, isRefetching } = useOrder(id);
    const validId = Number.isInteger(id) && id > 0;

    if (validId && isPending) return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={3} />;
    if (order !== undefined) return <OrderRecord key={order.id} order={order} />;

    const notFound = !validId || proxyErrorStatus(error) === 404;
    return (
        <RecordPage
            archetype="single"
            header={{
                title: t("resource"),
                back: { href: routes.orders.list.generate(), label: t("backToList") },
                sticky: false,
            }}
            main={
                notFound ? (
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.orders.list.generate()}
                        backLabel={t("backToList")}
                    />
                ) : (
                    <RecordLoadError onRetry={() => void refetch()} isRetrying={isRefetching} />
                )
            }
        />
    );
}

type DialogKind =
    | "ship"
    | "tracking"
    | "markPaid"
    | "cancel"
    | "refund"
    | "cancelAndRefund"
    | "trash"
    | "unlock"
    | "shortcuts"
    | StatusMove;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ACTION_ICON: Record<OrderActionId, Icon> = {
    submitDraft: Check,
    cancelDraft: XCircle,
    ship: Truck,
    markPaid: HandCoins,
    confirmTransfer: Landmark,
    editTracking: Pencil,
    hold: Clock,
    cancel: XCircle,
    markFailed: AlertTriangle,
    refund: Undo2,
    cancelAndRefund: XCircle,
    complete: Check,
    reopen: RotateCcw,
};

/** The header payment pill's tone: money still to collect is amber, a failure red, a partial refund blue. */
const PILL_TONE = {
    awaiting_collection: "warning",
    awaiting_transfer: "warning",
    partially_refunded: "info",
    failed: "danger",
} as const satisfies Record<HeaderPaymentPill, "warning" | "info" | "danger">;

const DANGER_ACTIONS: ReadonlySet<OrderActionId> = new Set(["cancel", "cancelDraft", "cancelAndRefund", "markFailed"]);

/** The dialog each named action opens. */
function dialogFor(action: OrderActionId): DialogKind {
    switch (action) {
        case "ship":
            return "ship";
        case "markPaid":
        case "confirmTransfer":
            return "markPaid";
        case "editTracking":
            return "tracking";
        case "cancel":
            return "cancel";
        case "refund":
            return "refund";
        case "cancelAndRefund":
            return "cancelAndRefund";
        default:
            return action;
    }
}

/** Typing in a field must never trigger a page shortcut. */
function isTyping(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    );
}

/**
 * One order, to act on rather than to edit (§3): the header names the order and offers the next step
 * for its state as the one primary (from {@link orderActions}, never a free status picker), the main
 * column says what is next, what the customer wrote, what was sold and for how much, the shipment,
 * the payment and the activity; the aside holds the customer, the address and the facts.
 */
function OrderRecord({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record");
    const tRisk = useTranslations("Orders.list.riskFlags");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const copy = useCopyToClipboard();
    const resend = useResendConfirmation();
    const tTab = useTranslations("Tab.live");
    const reasons = useTranslations("Common.reasons");
    const tStatus = useTranslations("OrderStatus");
    useTabTitle(titleParts(tTab("order", { number: formatOrderNumber(order.orderNumber, locale) }), tStatus(order.status)));
    const deleteOrder = useDeleteOrder();
    const openPdf = orderPdfSheet.useOpen();
    const warmPdf = useWarmOrderPdf(order);
    const channel = useChannelLabel();
    const { data: carriers = [] } = useShippingCarriers();

    const plan = orderActions(order);
    const tSamples = useTranslations("Samples");
    const lockedReason = plan.readOnly ? tSamples("orderReason") : undefined;
    const step = orderNextStep(order);
    const editor = useItemsEditor(order);
    const guard = useLeaveGuardController(editor.editing && editor.changes > 0);
    const [dialog, setDialog] = useState<DialogKind | null>(null);
    const number = formatOrderNumber(order.orderNumber, locale);
    const open = (kind: DialogKind) => setDialog(kind);
    const close = () => setDialog(null);
    const run = (action: OrderActionId) => open(dialogFor(action));

    const editorRef = useRef(editor);
    useEffect(() => {
        editorRef.current = editor;
    });
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            const mod = event.metaKey || event.ctrlKey;
            if (mod && event.key.toLowerCase() === "p") {
                event.preventDefault();
                if (document.querySelector("[role=dialog],[role=alertdialog]") !== null) return;
                openPdf({ ids: [order.id], document: event.shiftKey ? "packing-slip" : "invoice" });
                return;
            }
            if (mod && event.key.toLowerCase() === "s") {
                if (!editorRef.current.editing) return;
                event.preventDefault();
                void editorRef.current.save();
                return;
            }
            if (mod || event.altKey || isTyping(event.target)) return;
            if (document.querySelector("[role=dialog],[role=alertdialog]") !== null) return;
            if (event.key === "?") {
                event.preventDefault();
                setDialog("shortcuts");
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [openPdf, order.id]);

    const actionLabel = (action: OrderActionId) => t(`actions.${action}`);
    const menuItem = (action: OrderActionId, separatorBefore = false): RecordMenuItem => {
        const IconComponent = ACTION_ICON[action];
        return {
            id: action,
            label: actionLabel(action),
            icon: <IconComponent aria-hidden="true" />,
            onSelect: () => run(action),
            tone: DANGER_ACTIONS.has(action) ? "danger" : undefined,
            separatorBefore,
        };
    };

    const reportItem = useReportMenuItem("order", { topic: "orders", ref: { kind: "order", id: order.id } });
    /** On a sample order the menu keeps only what still works; the banner and the primary say why the rest is off. */
    const offered = new Set(plan.readOnly ? ["copy-number", "shortcuts", reportItem.id] : []);
    const everything: RecordMenuItem[] = [
        {
            id: "resend",
            label: t("actions.resend"),
            icon: <Mail aria-hidden="true" />,
            onSelect: () =>
                void runWithToast(() => resend.mutateAsync({ id: order.id }), {
                    success: t("feedback.resent"),
                    error: t("feedback.resendFailed"),
                }),
            disabled: order.status === "draft",
            description: order.status === "draft" ? t("actions.resendDraft") : undefined,
        },
        ...plan.overflow.map((action, index) => menuItem(action, index === 0)),
        {
            id: "copy-number",
            label: t("actions.copyNumber"),
            icon: <Copy aria-hidden="true" />,
            onSelect: () => copy(String(order.orderNumber)),
            separatorBefore: true,
        },
        {
            id: "shortcuts",
            label: t("actions.shortcuts"),
            icon: <Keyboard aria-hidden="true" />,
            onSelect: () => open("shortcuts"),
            shortcut: "?",
        },
        ...(order.isLocked
            ? [{ id: "unlock", label: t("actions.unlock"), icon: <Unlock aria-hidden="true" />, onSelect: () => open("unlock") }]
            : []),
        {
            ...reportItem,
        },
        {
            id: "trash",
            label: t("actions.trash"),
            icon: <Trash2 aria-hidden="true" />,
            onSelect: () => open("trash"),
            tone: "danger" as const,
            separatorBefore: true,
        },
    ];
    const overflow = plan.readOnly ? everything.filter((item) => offered.has(item.id)) : everything;

    const pdfItems: RecordMenuItem[] = [
        {
            id: "invoice",
            label: t("actions.invoice"),
            icon: <FileText aria-hidden="true" />,
            onIntent: () => warmPdf("invoice"),
            onSelect: () => openPdf({ ids: [order.id], document: "invoice" }),
        },
        {
            id: "packing-slip",
            label: t("actions.packingSlip"),
            icon: <Package aria-hidden="true" />,
            onIntent: () => warmPdf("packing-slip"),
            onSelect: () => openPdf({ ids: [order.id], document: "packing-slip" }),
        },
    ];

    const pill = headerPaymentPill(order);
    const line = order.shippingLines[0];
    const meta = [
        <span key="date" title={formatDateTime(order.createdAt, locale)}>
            {formatDateTime(order.createdAt, locale)}
        </span>,
        channel(order),
        paymentMethodName(order, locale) || null,
        line === undefined ? null : line.methodTitle[locale] || line.methodTitle.fa,
        t("meta.items", { count: order.itemCount, label: formatNumber(order.itemCount, locale) }),
    ]
        .filter((part) => part !== null && part !== "")
        .flatMap((part, index) => (index === 0 ? [part] : [" · ", part]));

    const primaryAction = editor.editing ? (
        <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void editor.save()}
            disabledReason={editor.changes === 0 ? reasons("nothingChanged") : undefined}
            isLoading={editor.isSaving}
            data-testid="save-items"
        >
            {t("actions.saveItems")}
        </Button>
    ) : plan.primary !== null ? (
        <PrimaryAction
            action={plan.primary}
            label={actionLabel(plan.primary)}
            onClick={() => run(plan.primary as OrderActionId)}
            disabledReason={lockedReason}
        />
    ) : undefined;

    const banners: ReactNode[] = [];
    if (plan.readOnly) {
        banners.push(
            <RecordBanner
                key="sample"
                tone="neutral"
                action={
                    <RemoveSamplesButton
                        onRemoved={() => guard.leave(() => router.push(routes.orders.list.generate() as never))}
                    />
                }
            >
                {tSamples("order")}
            </RecordBanner>,
        );
    }
    if (order.isLocked) {
        banners.push(
            <RecordBanner key="locked" tone="neutral" icon={Lock}>
                {t("lockedBanner")}
            </RecordBanner>,
        );
    }
    if (order.riskFlags.length > 0) {
        const labels = order.riskFlags.map((flag) =>
            tRisk.has(`${flag}.label` as never) ? tRisk(`${flag}.label` as never) : flag,
        );
        banners.push(
            <RecordBanner key="risk" tone="warning" icon={ShieldAlert}>
                {t("riskBanner", { flags: labels.join(" · ") })}
            </RecordBanner>,
        );
    }

    return (
        <LeaveGuardBoundary guard={guard}>
            <orderPdfSheet.Host />
            <RecordPage
                archetype="split"
                header={{
                    title: t("title", { number }),
                    back: { href: routes.orders.list.generate(), label: t("backToList") },
                    badges: (
                        <>
                            <OrderStatusBadge status={order.status} />
                            {pill !== null && (
                                <span data-testid="header-payment-pill" className="inline-flex">
                                    <StatusBadge tone={PILL_TONE[pill]} dot={false}>
                                        {t(`paymentPill.${pill}`)}
                                    </StatusBadge>
                                </span>
                            )}
                        </>
                    ),
                    subtitle: <span data-testid="order-meta">{meta}</span>,
                    overflow: <RecordOverflowMenu items={overflow} folded={pdfItems} />,
                    actions: <PdfMenu items={pdfItems} label={t("actions.print")} />,
                    primaryAction,
                }}
                banner={banners.length > 0 ? <div className="flex flex-col gap-2">{banners}</div> : undefined}
                lead={<CustomerCard order={order} />}
                main={
                    <>
                        {!editor.editing && !plan.readOnly && (
                            <NextStep
                                order={order}
                                tone={step.tone}
                                stepKey={step.key}
                                amount={step.amount}
                                secondary={plan.secondary}
                                onAction={run}
                                carrier={carrierLabel(order.shippingInfo?.carrier ?? null, carriers, locale)}
                            />
                        )}
                        {order.customerNote !== null && <CustomerNote text={order.customerNote} />}
                        <ItemsCard order={order} plan={plan} editor={editor} />
                        <ShippingCard
                            order={order}
                            onEditTracking={
                                plan.readOnly || order.isLocked || order.status === "refunded"
                                    ? undefined
                                    : () => open("tracking")
                            }
                        />
                        <PaymentCard order={order} onRefund={plan.canRefund ? () => open("refund") : undefined} />
                    </>
                }
                activity={<ActivityCard order={order} />}
                aside={
                    <>
                        <AddressCard order={order} />
                        <DetailsCard order={order} />
                        {plan.readOnly ? null : <MetaFieldsCard order={order} />}
                    </>
                }
            >
                <ShipOrderDialog order={order} mode="ship" open={dialog === "ship"} onOpenChange={(next) => !next && close()} />
                <ShipOrderDialog
                    order={order}
                    mode="tracking"
                    open={dialog === "tracking"}
                    onOpenChange={(next) => !next && close()}
                />
                <MarkPaidDialog order={order} open={dialog === "markPaid"} onOpenChange={(next) => !next && close()} />
                <CancelOrderDialog order={order} open={dialog === "cancel"} onOpenChange={(next) => !next && close()} />
                <OverlayTarget target={dialog === "refund" || dialog === "cancelAndRefund" ? dialog : null}>
                    {(kind, { open: refundOpen }) => (
                        <RefundDialog
                            order={order}
                            refundable={plan.refundable}
                            full={kind === "cancelAndRefund"}
                            open={refundOpen}
                            onOpenChange={(next) => !next && close()}
                        />
                    )}
                </OverlayTarget>
                {(["submitDraft", "cancelDraft", "hold", "markFailed", "complete", "reopen"] as const).map((move) => (
                    <StatusMoveDialog
                        key={move}
                        order={order}
                        move={move}
                        open={dialog === move}
                        onOpenChange={(next) => !next && close()}
                    />
                ))}
                <UnlockOrderDialog order={order} open={dialog === "unlock"} onOpenChange={(next) => !next && close()} />
                <ConfirmDialog
                    open={dialog === "trash"}
                    onOpenChange={(next) => !next && close()}
                    title={t("trash.title", { number })}
                    description={t("trash.body")}
                    confirmLabel={t("trash.confirm")}
                    cancelLabel={t("trash.cancel")}
                    tone="danger"
                    onConfirm={() =>
                        runWithToast(
                            () => deleteOrder.mutateAsync({ id: order.id }),
                            { success: t("trash.done"), error: t("trash.failed") },
                            { rethrow: true },
                        ).then(() => guard.leave(() => router.push(routes.orders.list.generate() as never)))
                    }
                />
                <DetailKeyboardHelp open={dialog === "shortcuts"} onOpenChange={(next) => (next ? open("shortcuts") : close())} />
            </RecordPage>
        </LeaveGuardBoundary>
    );
}

interface PrimaryActionProps {
    action: OrderActionId;
    label: string;
    onClick: () => void;
    disabledReason: string | undefined;
}

function PrimaryAction({ action, label, onClick, disabledReason }: PrimaryActionProps) {
    const IconComponent = ACTION_ICON[action];
    return (
        // oxlint-disable-next-line raayti/single-primary-action -- the header renders this or «ذخیرهٔ اقلام», never both (the edit mode swaps them)
        <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onClick}
            disabledReason={disabledReason}
            data-testid="order-primary"
            data-action={action}
        >
            <IconComponent aria-hidden="true" />
            {label}
        </Button>
    );
}

/** «خروجی PDF» as an outline menu: the invoice (Mod+P) and the packing slip (Mod+Shift+P), each in the PDF sheet. */
function PdfMenu({ items, label }: { items: RecordMenuItem[]; label: string }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={(props) => (
                    <Button {...props} type="button" variant="outline" size="sm">
                        <FileText aria-hidden="true" />
                        {label}
                        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
                    </Button>
                )}
            />
            <DropdownMenuContent align="end" className="w-max">
                {items.map((item, index) => (
                    <DropdownMenuItem key={item.id} onClick={item.onSelect}>
                        {item.icon}
                        <span className="min-w-0 flex-1 whitespace-nowrap">{item.label}</span>
                        <DropdownMenuShortcut keys={index === 0 ? "Mod+P" : "Mod+Shift+P"} />
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

interface NextStepProps {
    order: AdminOrder;
    tone: Parameters<typeof NextStepCallout>[0]["tone"];
    stepKey: string;
    amount: number;
    secondary: OrderActionId | null;
    onAction: (action: OrderActionId) => void;
    carrier: string | null;
}

/** The §3.1 sentence for the order's state, the amount in bold, and at most one secondary button. */
function NextStep({ order, tone, stepKey, amount, secondary, onAction, carrier }: NextStepProps) {
    const t = useTranslations("Orders.record");
    const tReason = useTranslations("Orders.record.nextStepBody");
    const locale = useLocale() as Locale;
    const bold = (chunks: ReactNode) => <strong className="font-semibold tabular-nums">{chunks}</strong>;
    const rich = t.rich as unknown as (key: string, values: Record<string, unknown>) => ReactNode;
    const title = rich(`nextStep.${stepKey}`, { amount: formatMoney(amount, locale), b: bold });

    let body: ReactNode;
    if (stepKey === "completedShipped") {
        const code = order.shippingInfo?.trackingNumber;
        body = [
            carrier === null ? null : tReason("carrier", { carrier }),
            code ? (
                <span key="code">
                    {tReason("tracking")} <bdi dir="ltr">{code}</bdi>
                </span>
            ) : null,
        ]
            .filter((part) => part !== null)
            .flatMap((part, index) => (index === 0 ? [part] : [" · ", part]));
    } else if (stepKey === "cancelled" || stepKey === "refunded" || stepKey === "failed") {
        const row = [...order.history].reverse().find((entry) => entry.toStatus === order.status);
        if (row !== undefined) {
            const who = actorPhrase(row.actor, tReason);
            const typed = typedReason(row);
            body = [
                who,
                formatDate(row.occurredAt, locale, { day: "numeric", month: "long", year: "numeric" }),
                typed ? tReason("reason", { reason: typed }) : null,
            ]
                .filter((part) => part !== null && part !== "")
                .join(" · ");
        }
    } else if (stepKey === "codShipped" && order.shippingInfo?.shippedAt) {
        body = tReason("shippedAgo", { when: formatRelativeTime(order.shippingInfo.shippedAt, locale) });
    }

    const action =
        secondary === null ? undefined : (
            <Button type="button" size="sm" onClick={() => onAction(secondary)} data-testid="next-step-action">
                {t(`actions.${secondary}`)}
            </Button>
        );
    return (
        <NextStepCallout tone={tone} title={title} body={body === undefined || body === "" ? undefined : body} action={action} />
    );
}

/** «توسط مریم» / «سیستم» / «مشتری» for the row that ended the order. */
function actorPhrase(
    actor: AdminOrder["history"][number]["actor"],
    t: (key: string, values?: Record<string, string>) => string,
): string | null {
    if (actor.kind === "system") return t("bySystem");
    if (actor.kind === "customer") return t("byCustomer");
    if (actor.name) return t("by", { name: actor.name });
    return null;
}

/** A reason a person typed when cancelling (never a system code or a refund reference). */
function typedReason(row: AdminOrder["history"][number]): string {
    if (row.reason === null || row.actor.kind === "system") return "";
    if (/^[a-z0-9_.]+$/.test(row.reason) || row.reason.startsWith("Refund #")) return "";
    return row.reason.replace(/^Cancelled by customer:?\s*/, "");
}

/** What the customer wrote at checkout, as a quote under the next step (§3.3 (2)). */
function CustomerNote({ text }: { text: string }) {
    const t = useTranslations("Orders.record.customerNote");
    return (
        <figure className={`${calloutClass("neutral")} flex items-start gap-2.5`} data-testid="customer-note">
            <Quote aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-col gap-1">
                <figcaption className="flex flex-wrap items-baseline gap-x-2 font-medium text-foreground text-ui">
                    {t("title")}
                    <span className="font-normal text-meta text-muted-foreground">{t("when")}</span>
                </figcaption>
                <blockquote className="whitespace-pre-wrap break-words text-body text-foreground">{text}</blockquote>
            </div>
        </figure>
    );
}
