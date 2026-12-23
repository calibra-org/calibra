import {
    BellRing,
    CalendarClock,
    ChevronDown,
    CreditCard,
    FileDown,
    FileText,
    Flame,
    Heart,
    History,
    ListPlus,
    type LucideIcon,
    MapPin,
    MessageSquareText,
    Package,
    Pencil,
    Plus,
    Printer,
    RotateCcw,
    ShoppingCart,
    Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ORDER_TABS } from "#/lib/account-orders";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { rowsHint } from "../cart/count-hint";
import { CountHintMark } from "../cart/count-hint-mark";
import { AmountSkeleton } from "../cart/skeleton-parts";
import { ProductCardSkeleton, ProductRailSkeleton } from "../product/skeletons";
import { Button, ButtonLink } from "../ui/button";
import { EmptyState, LabelSkeleton, Skeleton, SkeletonText } from "../ui/feedback";
import { Field } from "../ui/field";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { LinkTabs } from "../ui/link-tabs";
import { FOCUS_RING, fieldClasses, iconButtonClasses } from "../ui/styles";

import { AccountNavList } from "./nav";
import { OrderCardSkeleton, OrderCounters } from "./orders";
import { AccountIdentitySkeleton, AccountPage, BadgeSkeleton, ItemThumbSkeleton, Panel } from "./parts";
import { ROW_SHOWN, RowsSkeleton } from "./rows-skeleton";
import { UnpaidPanelSkeleton } from "./unpaid";

/**
 * The account pages' loading states, one per page, inside the account shell (the sidebar stays). Each is
 * the page itself with only the shopper's own data left open: real headings, labels, tabs, icons and
 * links, in the frames the pages use (`AccountPage`, `Panel`, `OrderCard`, …). Shown by the page's
 * `ShopperHole`, so there is no `loading.tsx`: it would show a second, different one first.
 */

const BOX = "rounded-tile border border-divider bg-surface";
/** A list of rows in one box (alerts, lists), drawn by `RowsSkeleton`. */
const ROWS_BOX = `${BOX} group-data-rows/rows:block`;
const ROW_LINE = "border-t border-divider first:border-t-0";
const PANEL_ICON = "size-5 text-accent-ink";
/** The product grid and its cells (`ACCOUNT_GRID` in `views/account-simple.tsx`). */
const GRID_LOOK =
    "grid-cols-2 overflow-hidden rounded-tile border-s border-t border-divider bg-surface md:grid-cols-3 xl:grid-cols-4";
const GRID_CELL = "min-w-0 border-e border-b border-divider";

/** Every skeleton's root: busy, with one loading text for screen readers. */
function Loading({ children }: { children: ReactNode }) {
    const t = useTranslations("bazaar.common");
    return (
        <div aria-busy="true">
            <output className="sr-only">{t("loading")}</output>
            {children}
        </div>
    );
}

/** An empty list's box while nobody knows yet whether it is empty: its icon, and the words still open. */
function EmptyBoxSkeleton({
    icon,
    title,
    body,
    action,
    children,
}: {
    icon: LucideIcon;
    /** The real words: they hold their exact space under the bars. */
    title: string;
    body?: string;
    action?: string;
    children?: ReactNode;
}) {
    return (
        <div className={BOX}>
            <EmptyState
                icon={icon}
                title={<LabelSkeleton>{title}</LabelSkeleton>}
                body={body ? <LabelSkeleton>{body}</LabelSkeleton> : undefined}
                action={
                    action ? (
                        <span aria-hidden="true" className="relative flex h-11 items-center px-4 text-body font-bold">
                            <span className="invisible">{action}</span>
                            <Skeleton className="absolute inset-0 rounded-control" />
                        </span>
                    ) : undefined
                }
            />
            {children}
        </div>
    );
}

/** "See all ›" in a panel's header (the overview's own link). */
function PanelLink({ href, children }: { href: string; children: string }) {
    return (
        <ShopLink
            href={href}
            className={cn(
                "inline-flex items-center gap-0.5 rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink",
                FOCUS_RING,
            )}
        >
            {children}
            <ChevronForward className="size-3.5" />
        </ShopLink>
    );
}

/** `/account`: the identity, the counters (dashes until they are read), the menu on phones, the latest orders. */
export function OverviewSkeleton() {
    const t = useTranslations("bazaar.account");
    const th = useTranslations("accountHome");
    const tn = useTranslations("accountNav");
    return (
        <Loading>
            <AccountPage title={<SkeletonText className="w-32" />} barTitle={tn("title")}>
                <div className={`${BOX} p-4 lg:hidden`}>
                    <AccountIdentitySkeleton size="lg" />
                </div>
                <Panel
                    title={th("myOrders")}
                    action={<PanelLink href={routes.account.orders.generate()}>{t("seeAll")}</PanelLink>}
                    bodyClassName="px-2 py-3 lg:px-4"
                >
                    <OrderCounters counts={null} />
                </Panel>
                <AwaitingSkeleton />
                <div className={`${BOX} px-3 lg:hidden`}>
                    <AccountNavList variant="list" />
                </div>
                <div className="hidden flex-col gap-3 lg:flex">
                    <div className="flex items-center gap-2">
                        <p className="flex-1 text-title font-bold text-foreground">{th("recentOrders")}</p>
                        <PanelLink href={routes.account.orders.generate()}>{t("allOrders")}</PanelLink>
                    </div>
                    <RowsSkeleton
                        hint={rowsHint("recent")}
                        usual={1}
                        listClassName="flex-col gap-3 group-data-rows/rows:flex"
                        row={<OrderCardSkeleton />}
                        empty={
                            <div className={BOX}>
                                <EmptyState
                                    compact
                                    icon={Package}
                                    title={<LabelSkeleton>{th("noOrders")}</LabelSkeleton>}
                                    action={<Skeleton className="h-11 w-25 rounded-control" />}
                                />
                            </div>
                        }
                    />
                </div>
                <div className={`${BOX} flex items-center gap-3 p-4 max-lg:hidden`}>
                    <span className="grid size-11 place-items-center rounded-full bg-sale/10 text-sale">
                        <Heart aria-hidden="true" className="size-5 fill-current" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <SkeletonText className="text-body" widths={["w-24"]} />
                        <SkeletonText className="text-body-sm" widths={["w-12"]} />
                    </span>
                    <ChevronForward className="text-muted-foreground" />
                </div>
                <div className="hidden in-data-viewed:block">
                    <Panel bodyClassName="p-3 lg:p-4">
                        <ProductRailSkeleton title={tn("recentlyViewed")} icon={History} />
                    </Panel>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** The products waiting for a review: only in a browser whose last visit had some, with as many pictures. */
function AwaitingSkeleton() {
    const th = useTranslations("accountHome");
    return (
        <div className="group/rows not-data-rows:hidden" suppressHydrationWarning>
            <CountHintMark hint={rowsHint("awaiting")} />
            <Panel
                title={th("awaitingTitle")}
                icon={<MessageSquareText aria-hidden="true" className={PANEL_ICON} />}
                action={<SkeletonText className="w-16 py-1 text-body-sm" />}
            >
                <div aria-hidden="true" className="flex gap-3 overflow-hidden">
                    {ROW_SHOWN.map((shown) => (
                        <div key={shown} className={cn("hidden shrink-0", shown)}>
                            <ItemThumbSkeleton size={76} />
                        </div>
                    ))}
                </div>
            </Panel>
        </div>
    );
}

/** `/account/orders`: the tabs (dashes for the counts) and as many cards as last time. */
export function OrdersSkeleton() {
    const t = useTranslations("accountOrders");
    const ta = useTranslations("bazaar.account");
    return (
        <Loading>
            <AccountPage title={t("title")}>
                <LinkTabs
                    label={t("tabsLabel")}
                    active="current"
                    className="max-lg:-mt-4 max-lg:bg-surface"
                    tabs={ORDER_TABS.map((key) => ({
                        value: key,
                        label: t(`tabs.${key}`),
                        href: routes.account.orders.generate(undefined, { tab: key }),
                    }))}
                />
                <RowsSkeleton
                    hint={rowsHint("orders")}
                    usual={1}
                    listClassName="flex-col gap-3 group-data-rows/rows:flex"
                    row={<OrderCardSkeleton />}
                    empty={<EmptyBoxSkeleton icon={Package} title={t("empty.current")} action={ta("startShopping")} />}
                />
            </AccountPage>
        </Loading>
    );
}

/** A label over its value (the order's facts, the invoice's buyer). */
function FactSkeleton({ label, width, className }: { label: string; width: string; className?: string }) {
    return (
        <div className={className}>
            <dt className="text-body-sm text-muted-foreground">{label}</dt>
            <dd>
                <SkeletonText widths={[width]} />
            </dd>
        </div>
    );
}

/** `/account/orders/[id]`: a paid order with two items, the usual case. */
export function OrderDetailSkeleton() {
    const t = useTranslations("order");
    const ta = useTranslations("orderActions");
    const tb = useTranslations("bazaar.account");
    const tc = useTranslations("cart");
    return (
        <Loading>
            <AccountPage title={<SkeletonText className="w-32" />}>
                <Panel bodyClassName="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <BadgeSkeleton className="w-22" />
                        <BadgeSkeleton />
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body sm:grid-cols-4">
                        <FactSkeleton label={tb("orderCode")} width="w-12" />
                        <FactSkeleton label={tb("placedOn")} width="w-20" />
                        <FactSkeleton label={tb("itemCount")} width="w-6" />
                        <FactSkeleton label={t("total")} width="w-28" />
                    </dl>
                    <div inert className="flex flex-wrap gap-2 border-t border-divider pt-3">
                        <Button variant="outline" size="sm" iconStart={<FileText aria-hidden="true" className="size-4" />}>
                            {ta("invoice")}
                        </Button>
                        <Button variant="outline" size="sm" iconStart={<ShoppingCart aria-hidden="true" className="size-4" />}>
                            {ta("buyAgain")}
                        </Button>
                    </div>
                </Panel>
                <UnpaidPanelSkeleton />
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
                    <div className="flex min-w-0 flex-col gap-4">
                        <Panel
                            title={t("items")}
                            icon={<Package aria-hidden="true" className={PANEL_ICON} />}
                            bodyClassName="py-1"
                        >
                            <div aria-hidden="true" className="divide-y divide-divider">
                                <OrderLineSkeleton />
                                <OrderLineSkeleton />
                            </div>
                        </Panel>
                        <Panel title={t("timeline")} icon={<CalendarClock aria-hidden="true" className={PANEL_ICON} />}>
                            <div aria-hidden="true" className="flex flex-col">
                                <TimelineSkeleton />
                                <TimelineSkeleton last />
                            </div>
                        </Panel>
                    </div>
                    <div className="flex flex-col gap-4">
                        <Panel title={tb("paymentSummary")}>
                            <dl className="flex flex-col gap-2.5 text-body">
                                <TotalSkeleton label={tc("subtotal")} />
                                <TotalSkeleton label={tc("shipping")} />
                                <TotalSkeleton label={tc("tax")} />
                                <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-divider pt-3">
                                    <dt className="font-bold text-foreground">{tc("total")}</dt>
                                    <dd>
                                        <AmountSkeleton size="md" className="w-28" />
                                    </dd>
                                </div>
                            </dl>
                        </Panel>
                        <Panel title={t("shippingTo")} icon={<MapPin aria-hidden="true" className={PANEL_ICON} />}>
                            <div className="flex flex-col gap-0.5 text-body leading-7">
                                <SkeletonText widths={["w-28"]} />
                                <SkeletonText widths={["w-52"]} />
                                <SkeletonText widths={["w-32"]} />
                                <SkeletonText widths={["w-24"]} />
                            </div>
                            <SkeletonText className="mt-2 text-body-sm" widths={["w-24"]} />
                        </Panel>
                        <Panel title={t("payment")} icon={<CreditCard aria-hidden="true" className={PANEL_ICON} />}>
                            <SkeletonText className="text-body" widths={["w-20"]} />
                            <div className="mt-2 flex items-center gap-2">
                                <BadgeSkeleton />
                                <SkeletonText className="w-28 text-body-sm" />
                            </div>
                        </Panel>
                    </div>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** One bought item: the name wraps on phones. */
function OrderLineSkeleton() {
    return (
        <div className="flex items-start gap-3 py-3">
            <ItemThumbSkeleton size={72} />
            <div className="min-w-0 flex-1">
                <SkeletonText className="text-body sm:hidden" lines={2} />
                <SkeletonText className="hidden text-body sm:block" widths={["w-3/5"]} />
                <span className="mt-1 flex items-baseline text-body-sm">
                    <AmountSkeleton />
                </span>
            </div>
        </div>
    );
}

function TimelineSkeleton({ last = false }: { last?: boolean }) {
    return (
        <div className={cn("relative flex gap-3", !last && "pb-4")}>
            {last ? null : <span className="absolute start-[0.6875rem] top-6 bottom-0 w-0.5 bg-divider" />}
            <Skeleton shape="circle" className="mt-1 size-6 shrink-0" />
            <div>
                <SkeletonText className="text-body" widths={["w-24"]} />
                <SkeletonText className="text-body-sm" widths={["w-32"]} />
            </div>
        </div>
    );
}

function TotalSkeleton({ label }: { label: string }) {
    return (
        <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>
                <AmountSkeleton />
            </dd>
        </div>
    );
}

const INVOICE_CELL = "border border-divider px-2 py-2";

/** `/account/orders/[id]/invoice`: the printed page with every heading and column in place. */
export function InvoiceSkeleton() {
    const t = useTranslations("invoice");
    const columns = [
        { label: "#", align: "text-center", width: "w-3" },
        { label: t("item"), align: "text-start", width: "w-56" },
        { label: t("qty"), align: "text-center", width: "w-4" },
        { label: t("unitPrice"), align: "text-end", width: "w-20" },
        { label: t("discount"), align: "text-end", width: "w-6" },
        { label: t("tax"), align: "text-end", width: "w-14" },
        { label: t("lineTotal"), align: "text-end", width: "w-20" },
    ];
    return (
        <Loading>
            <AccountPage
                title={t("title")}
                actions={
                    <div inert className="flex w-full flex-wrap items-center justify-between gap-2">
                        <Button variant="ghost" size="sm" iconStart={<ChevronBack />}>
                            {t("back")}
                        </Button>
                        <div className="flex items-center gap-3">
                            <span className="hidden text-body-sm text-muted-foreground xl:inline">{t("pdfHint")}</span>
                            <Button size="sm" iconStart={<Printer aria-hidden="true" className="size-4" />}>
                                {t("print")}
                            </Button>
                        </div>
                    </div>
                }
            >
                <div className={`${BOX} p-4 text-body-sm text-foreground sm:p-6`}>
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-foreground pb-4">
                        <div>
                            <SkeletonText className="text-title" widths={["w-24"]} />
                            <p className="text-body-sm text-muted-foreground">{t("seller")}</p>
                        </div>
                        <div className="text-end">
                            <p className="text-title font-bold">{t("title")}</p>
                            <dl className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                                {[t("orderNumber"), t("date"), t("paidOn")].map((label) => (
                                    <div key={label} className="flex justify-end gap-1.5">
                                        <dt>{label}</dt>
                                        <dd>
                                            <SkeletonText className="w-16" />
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </div>
                    </div>
                    <div className="mt-5 rounded-card border border-divider">
                        <p className="border-b border-divider bg-muted px-4 py-2 font-bold">{t("buyer")}</p>
                        <dl className="grid gap-x-6 gap-y-2 p-4 sm:grid-cols-3">
                            <FactSkeleton label={t("name")} width="w-24" />
                            <FactSkeleton label={t("nationalId")} width="w-24" />
                            <FactSkeleton label={t("phone")} width="w-24" />
                            <FactSkeleton label={t("address")} width="w-56" className="sm:col-span-2" />
                            <FactSkeleton label={t("postcode")} width="w-24" />
                        </dl>
                    </div>
                    <div className="mt-5 overflow-hidden">
                        <table className="w-full min-w-[40rem] border-collapse">
                            <thead>
                                <tr className="bg-muted text-muted-foreground">
                                    {columns.map((column) => (
                                        <th key={column.label} className={`${INVOICE_CELL} ${column.align} font-bold`}>
                                            {column.label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody aria-hidden="true">
                                {[0, 1].map((line) => (
                                    <tr key={line}>
                                        {columns.map((column, index) => (
                                            <td key={column.label} className={cn(INVOICE_CELL, index !== 1 && "align-middle")}>
                                                <SkeletonText
                                                    lines={index === 1 ? 2 : 1}
                                                    widths={index === 1 ? [column.width, "w-20"] : [column.width]}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="mt-5 flex flex-wrap items-start justify-between gap-6">
                        <dl className="flex flex-col gap-1 text-muted-foreground">
                            <div className="flex gap-1.5">
                                <dt>{t("paymentMethod")}</dt>
                                <dd>
                                    <SkeletonText className="w-16" />
                                </dd>
                            </div>
                            <SkeletonText className="pt-2" widths={["w-56"]} />
                        </dl>
                        <dl className="flex w-full max-w-xs flex-col gap-1.5 text-body">
                            {[t("itemsTotal"), t("shipping"), t("taxTotal")].map((label) => (
                                <TotalSkeleton key={label} label={label} />
                            ))}
                            <div className="flex justify-between gap-4 border-t-2 border-foreground pt-2 text-title-sm font-bold">
                                <dt>{t("grandTotal")}</dt>
                                <dd>
                                    <SkeletonText className="w-28" />
                                </dd>
                            </div>
                        </dl>
                    </div>
                    <SkeletonText className="mt-8 border-t border-divider pt-3 text-caption [&>span]:mx-auto" widths={["w-52"]} />
                </div>
            </AccountPage>
        </Loading>
    );
}

/** `/account/orders/[id]/return`: the form for one item (the page is linked only while a return is possible). */
export function ReturnRequestSkeleton() {
    const t = useTranslations("returns");
    const tc = useTranslations("common");
    return (
        <Loading>
            <AccountPage title={t("requestTitle")} subtitle={<SkeletonText className="inline-block w-56" />}>
                <Panel>
                    <div inert className="flex flex-col gap-5">
                        <div>
                            <p className="mb-2 text-title-sm font-bold text-foreground">{t("pickItems")}</p>
                            <div className="flex items-center gap-3 rounded-tile border border-divider p-3">
                                <ItemThumbSkeleton size={56} />
                                <div className="min-w-0 flex-1">
                                    <SkeletonText className="text-body sm:hidden" lines={2} />
                                    <SkeletonText className="hidden text-body sm:block" widths={["w-3/5"]} />
                                    <SkeletonText className="text-body-sm" widths={["w-24"]} />
                                </div>
                                <span className="h-9.5 w-26.5 shrink-0 rounded-control border border-border bg-surface shadow-xs" />
                            </div>
                        </div>
                        <Field label={t("reason")} htmlFor="sk-return-reason">
                            <span
                                className={fieldClasses({
                                    className: "flex h-11 items-center justify-between gap-2 text-muted-foreground",
                                })}
                            >
                                {t("chooseReason")}
                                <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                            </span>
                        </Field>
                        <Field
                            label={t("description")}
                            htmlFor="sk-return-description"
                            optional={tc("optional")}
                            hint={t("descriptionHint")}
                        >
                            <span className={fieldClasses({ className: "block min-h-24" })} />
                        </Field>
                        <div className="flex flex-col gap-2">
                            <p className="text-body-sm font-bold text-foreground">
                                {t("photos")} <span className="font-normal text-muted-foreground">{tc("optional")}</span>
                            </p>
                            <span className="size-20 rounded-card border border-dashed border-border-strong" />
                            <SkeletonText className="text-body-sm" widths={["w-52"]} />
                        </div>
                        <Button size="lg" className="w-full sm:w-auto sm:self-start">
                            {t("submit")}
                        </Button>
                    </div>
                </Panel>
            </AccountPage>
        </Loading>
    );
}

/** `/account/returns`: an empty box until this browser has seen a request. */
export function ReturnsSkeleton() {
    const t = useTranslations("returns");
    return (
        <Loading>
            <AccountPage title={t("title")} subtitle={t("intro")}>
                <RowsSkeleton
                    hint={rowsHint("returns")}
                    usual={0}
                    listClassName="flex-col gap-3 group-data-rows/rows:flex"
                    row={
                        <div className={`${BOX} p-4`}>
                            <div className="flex items-center gap-2">
                                <SkeletonText className="w-24 text-body" />
                                <BadgeSkeleton />
                                <ChevronForward className="ms-auto text-muted-foreground" />
                            </div>
                            <SkeletonText className="mt-1 text-body-sm" widths={["w-56"]} />
                            <div className="mt-3 flex gap-2">
                                <ItemThumbSkeleton size={56} />
                            </div>
                        </div>
                    }
                    empty={
                        <EmptyBoxSkeleton icon={RotateCcw} title={t("empty")} body={t("emptyBody")} action={t("toDelivered")} />
                    }
                />
            </AccountPage>
        </Loading>
    );
}

/** `/account/returns/[id]`: the four steps, the item and the dates. */
export function ReturnSkeleton() {
    const t = useTranslations("returns");
    return (
        <Loading>
            <AccountPage title={<SkeletonText className="w-32" />} subtitle={<SkeletonText className="inline-block w-24" />}>
                <Panel bodyClassName="flex flex-col gap-4">
                    <div className="flex h-8 items-center">
                        <BadgeSkeleton className="w-24" />
                    </div>
                    <div className="grid grid-cols-4">
                        {(["requested", "approved", "received", "refunded"] as const).map((step, index) => (
                            <div key={step} className="relative flex flex-col items-center gap-1.5 text-center">
                                {index > 0 ? (
                                    <span className="absolute top-4 -start-1/2 h-0.5 w-full -translate-y-1/2 bg-divider" />
                                ) : null}
                                <span className="relative size-8 rounded-full border-2 border-border-strong bg-surface" />
                                <span className="text-body-sm text-muted-foreground">{t(`steps.${step}`)}</span>
                            </div>
                        ))}
                    </div>
                </Panel>
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
                    <Panel title={t("items")} icon={<Package aria-hidden="true" className={PANEL_ICON} />}>
                        <div aria-hidden="true" className="flex items-center gap-3">
                            <ItemThumbSkeleton />
                            <div className="min-w-0 flex-1">
                                <SkeletonText className="text-body sm:hidden" lines={2} />
                                <SkeletonText className="hidden text-body sm:block" widths={["w-3/5"]} />
                                <SkeletonText className="text-body-sm" widths={["w-12"]} />
                            </div>
                            <AmountSkeleton />
                        </div>
                        <p className="mt-4 text-body-sm text-muted-foreground">{t("estimateHint")}</p>
                        <div className="mt-4 flex flex-col gap-1 border-t border-divider pt-4 text-body">
                            <p className="font-bold text-foreground">{t("reason")}</p>
                            <SkeletonText widths={["w-32"]} />
                        </div>
                    </Panel>
                    <Panel title={t("dates")} icon={<CalendarClock aria-hidden="true" className={PANEL_ICON} />}>
                        <dl className="flex justify-between gap-3 text-body">
                            <dt className="text-muted-foreground">{t("requestedOn")}</dt>
                            <dd>
                                <SkeletonText className="w-20" />
                            </dd>
                        </dl>
                    </Panel>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** `/account/addresses`: the "add" button and one card, the usual address book. */
export function AddressesSkeleton() {
    const t = useTranslations("account");
    const ta = useTranslations("addresses");
    return (
        <Loading>
            <AccountPage title={t("addresses")}>
                <RowsSkeleton
                    hint={rowsHint("addresses")}
                    usual={1}
                    head={
                        <div inert className="mb-4 flex items-center justify-between gap-3">
                            <SkeletonText className="w-14 text-body" />
                            <Button variant="outline" iconStart={<Plus aria-hidden="true" className="size-4" />}>
                                {ta("addNew")}
                            </Button>
                        </div>
                    }
                    listClassName="gap-3 group-data-rows/rows:grid lg:grid-cols-2"
                    row={<AddressCardSkeleton />}
                    empty={<EmptyBoxSkeleton icon={MapPin} title={ta("empty")} action={ta("addNew")} />}
                />
            </AccountPage>
        </Loading>
    );
}

function AddressCardSkeleton() {
    return (
        <div className={`${BOX} space-y-2 p-4`}>
            <div className="flex h-7.75 items-center gap-2">
                <Skeleton shape="circle" className="size-4.5 shrink-0" />
                <SkeletonText className="w-14 text-body" />
            </div>
            <SkeletonText className="text-body leading-7" widths={["w-4/5"]} />
            <SkeletonText className="text-body-sm" widths={["w-3/5"]} />
        </div>
    );
}

/** `/account/alerts`: an empty box until this browser has seen an alert. */
export function AlertsSkeleton() {
    const t = useTranslations("alerts");
    const tb = useTranslations("bazaar.account");
    return (
        <Loading>
            <AccountPage title={t("title")} subtitle={t("pageBody")}>
                <RowsSkeleton
                    hint={rowsHint("alerts")}
                    usual={0}
                    listClassName={ROWS_BOX}
                    rowClassName={ROW_LINE}
                    row={
                        <div className="flex flex-wrap items-center gap-3 p-4">
                            <ItemThumbSkeleton />
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <SkeletonText className="text-body sm:hidden" lines={2} />
                                <SkeletonText className="hidden text-body sm:block" widths={["w-3/5"]} />
                                <SkeletonText className="text-body-sm" widths={["w-40"]} />
                            </div>
                            <div className="flex h-8 items-center gap-2 max-sm:w-full max-sm:justify-end">
                                <Skeleton className="h-5 w-16 rounded-pill" />
                                <Skeleton className="h-8 w-14 rounded-control" />
                            </div>
                        </div>
                    }
                    empty={
                        <EmptyBoxSkeleton
                            icon={BellRing}
                            title={t("empty")}
                            body={t("emptyBody")}
                            action={tb("browseProducts")}
                        />
                    }
                />
            </AccountPage>
        </Loading>
    );
}

/** `/account/downloads`: the empty box (few shops sell files, and most shoppers have none). */
export function DownloadsSkeleton() {
    const t = useTranslations("account");
    return (
        <Loading>
            <AccountPage title={t("downloads")}>
                <EmptyBoxSkeleton icon={FileDown} title={t("noDownloads")} />
            </AccountPage>
        </Loading>
    );
}

/** `/account/lists`: the favourites row every shopper has, then as many named lists as last time. */
export function ListsSkeleton() {
    const t = useTranslations("wishlist");
    const row = (icon: ReactNode) => (
        <div className="flex min-h-18 items-center gap-3 ps-4 pe-6">
            {icon}
            <span className="min-w-0 flex-1">
                <SkeletonText className="text-body" widths={["w-24"]} />
                <SkeletonText className="text-body-sm" widths={["w-12"]} />
            </span>
            <ChevronForward className="text-muted-foreground" />
        </div>
    );
    return (
        <Loading>
            <AccountPage title={t("myLists")} subtitle={t("myListsBody")}>
                <div className="flex flex-col gap-4">
                    <RowsSkeleton
                        hint={rowsHint("lists")}
                        usual={1}
                        listClassName={ROWS_BOX}
                        rowClassName={ROW_LINE}
                        row={row(<Skeleton shape="circle" className="size-11 shrink-0" />)}
                        empty={null}
                    />
                    <div inert>
                        <Button variant="outline" iconStart={<ListPlus aria-hidden="true" className="size-4.5" />}>
                            {t("newList")}
                        </Button>
                    </div>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** `/account/lists/[id]`: the product grid with the "move / remove" row under each card. */
export function ListSkeleton() {
    const t = useTranslations("wishlist");
    return (
        <Loading>
            <AccountPage
                title={<SkeletonText className="w-32" />}
                actions={
                    <ButtonLink
                        href={routes.account.lists.generate()}
                        variant="ghost"
                        size="sm"
                        iconStart={<ChevronBack />}
                        className="max-lg:hidden"
                    >
                        {t("allLists")}
                    </ButtonLink>
                }
            >
                <RowsSkeleton
                    hint={rowsHint("list")}
                    usual={4}
                    listClassName={`${GRID_LOOK} group-data-rows/rows:grid`}
                    rowClassName={GRID_CELL}
                    row={
                        <>
                            <ProductCardSkeleton variant="grid" rating />
                            <div className="flex items-center justify-end border-t border-divider px-2 py-1.5">
                                <span className={iconButtonClasses({ size: "md", className: "text-muted-foreground" })}>
                                    <Trash2 aria-hidden="true" className="size-4.5" />
                                </span>
                            </div>
                        </>
                    }
                    empty={
                        <EmptyBoxSkeleton icon={Heart} title={t("emptyList")} body={t("emptyListBody")} action={t("browse")}>
                            <SuggestionsSkeleton />
                        </EmptyBoxSkeleton>
                    }
                />
            </AccountPage>
        </Loading>
    );
}

/** The best sellers under an empty list or history (`EmptySuggestions`). */
function SuggestionsSkeleton() {
    const t = useTranslations("bazaar.catalog");
    return (
        <div className="px-4 pb-4">
            <ProductRailSkeleton title={t("popularNow")} icon={Flame} />
        </div>
    );
}

/** `/account/recently-viewed`: the grid for a browser that has looked at products, the empty box for one that has not. */
export function RecentlyViewedSkeleton() {
    const t = useTranslations("recent");
    return (
        <Loading>
            <AccountPage title={t("title")} subtitle={t("pageBody")}>
                <div aria-hidden="true" className={`${GRID_LOOK} hidden in-data-viewed:grid`}>
                    {Array.from({ length: 8 }, (_, index) => (
                        <div key={index} className={GRID_CELL}>
                            <ProductCardSkeleton variant="grid" />
                        </div>
                    ))}
                </div>
                <div className="in-data-viewed:hidden">
                    <EmptyBoxSkeleton icon={History} title={t("empty")} body={t("emptyBody")} action={t("browse")}>
                        <SuggestionsSkeleton />
                    </EmptyBoxSkeleton>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** `/account/profile`: every label is known; only the shopper's values are open. */
export function ProfileSkeleton() {
    const t = useTranslations("personal");
    const pencil = (
        <span className={iconButtonClasses({ size: "md", className: "text-accent-ink" })}>
            <Pencil aria-hidden="true" className="size-4.5" />
        </span>
    );
    const field = (label: string, width: string, end: ReactNode = pencil, badge = false) => (
        <div className="flex min-h-18 items-center gap-3 bg-surface px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-body-sm text-muted-foreground">{label}</p>
                <div className="flex items-center gap-2 text-body">
                    <SkeletonText className={width} />
                    {badge ? <Skeleton className="h-5 w-14 rounded-pill" /> : null}
                </div>
            </div>
            {end}
        </div>
    );
    const heading = "text-title-sm font-bold text-foreground";
    const box = "grid gap-px overflow-hidden rounded-tile border border-divider bg-divider sm:grid-cols-2";
    return (
        <Loading>
            <AccountPage title={t("title")}>
                <div inert className="flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                        <p className={heading}>{t("identity")}</p>
                        <div className={box}>
                            {field(t("fullName"), "w-28")}
                            {field(t("nationalId"), "w-24")}
                            {field(t("birthDate"), "w-24")}
                            {field(t("gender"), "w-12")}
                        </div>
                    </div>
                    <div className="flex flex-col gap-2">
                        <p className={heading}>{t("contact")}</p>
                        <div className={box}>
                            {field(t("phone"), "w-28", null, true)}
                            {field(t("email"), "w-36")}
                        </div>
                        <p className="text-body-sm text-muted-foreground">{t("phoneHint")}</p>
                    </div>
                    <div className="flex flex-col gap-2">
                        <p className={heading}>{t("preferences")}</p>
                        <div className={`${BOX} px-4`}>
                            <div className="flex min-h-12 items-center gap-3 py-2">
                                <span className="min-w-0 flex-1">
                                    <span className="block text-body font-medium text-foreground">{t("newsletter")}</span>
                                    <span className="block text-body-sm text-muted-foreground">{t("newsletterHint")}</span>
                                </span>
                                <span className="h-6 w-11 shrink-0 rounded-pill bg-surface ring-[1.5px] ring-control-border/55 ring-inset" />
                            </div>
                        </div>
                    </div>
                </div>
            </AccountPage>
        </Loading>
    );
}

/** `/account/reviews`: the tabs, and the products waiting for a review as many as last time. */
export function ReviewsSkeleton() {
    const t = useTranslations("myReviews");
    const tabs = ["awaiting", "pending", "approved", "rejected"] as const;
    return (
        <Loading>
            <AccountPage title={t("title")}>
                <LinkTabs
                    label={t("title")}
                    active="awaiting"
                    className="max-lg:-mt-4 max-lg:bg-surface"
                    tabs={tabs.map((key) => ({
                        value: key,
                        label: t(`tabs.${key}`),
                        href: routes.account.reviews.generate(undefined, { tab: key }),
                        count: key === "awaiting" ? undefined : null,
                    }))}
                />
                <RowsSkeleton
                    hint={rowsHint("reviews")}
                    usual={0}
                    listClassName="gap-3 group-data-rows/rows:grid md:grid-cols-2"
                    row={
                        <div className={`${BOX} flex items-center gap-3 p-3`}>
                            <ItemThumbSkeleton size={72} />
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <SkeletonText className="text-body" lines={2} />
                                <SkeletonText className="text-body-sm" widths={["w-40"]} />
                                <div inert>
                                    <Button size="sm" variant="secondary">
                                        {t("writeReview")}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    }
                    empty={<EmptyBoxSkeleton icon={MessageSquareText} title={t("emptyAwaiting")} />}
                />
            </AccountPage>
        </Loading>
    );
}
