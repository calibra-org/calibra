import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";

import { adminString } from "#/mocks/admin-strings";
import { orderNo } from "#/mocks/dashboard-format";
import { type OrderStatus, ordersList, orderTabs, type PaymentMethod, type PaymentState } from "#/mocks/demo-shop";

import { people } from "./data";
import {
    Badge,
    Btn,
    CountTabs,
    DateCell,
    Entity,
    GridCard,
    Icon,
    IdCell,
    MoneyCell,
    num,
    Overflow,
    Page,
    PageHeader,
    Pager,
    Phone,
    Primary,
    Table,
    type Tone,
    Toolbar,
} from "./kit";

/**
 * «سفارش‌ها» (`views/orders/list/orders-list.tsx`): the header with the overflow and «سفارش جدید»,
 * the status tabs with «وضعیت‌های دیگر», the toolbar with both date chips, then the grid's default
 * columns (two-line rows, newest first). The rows are chapter 2's orders list, so #1048 to #1041
 * read the same here, on the dashboard and in the chapter.
 */

const STATUS_TONE: Record<OrderStatus, Tone> = {
    pending: "warning",
    processing: "info",
    completed: "success",
    cancelled: "neutral",
};

const PAYMENT: Record<PaymentState, { tone: Tone; label: string }> = {
    paid: { tone: "success", label: "پرداخت‌شده" },
    awaiting_payment: { tone: "warning", label: "در انتظار پرداخت" },
    awaiting_collection: { tone: "neutral", label: "در انتظار دریافت وجه" },
};

const METHOD: Record<PaymentMethod, string> = { zarinpal: "زرین‌پال", zibal: "زیبال", cod: "پرداخت در محل" };

const ITEMS: Readonly<Record<number, number>> = { 1048: 2, 1047: 1, 1046: 2, 1045: 1, 1044: 1, 1043: 1, 1042: 1, 1041: 2 };

const phoneOf = (name: string) => Object.values(people).find((person) => person.name === name)?.phone ?? "0912 000 0000";

function MethodCell({ method }: { method: PaymentMethod }) {
    const brand = method === "cod" ? undefined : (providerBrands[method]?.logo as LogoAsset | undefined);
    return (
        <span className="flex min-w-0 items-center gap-1.5 text-ui">
            <span className="inline-flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-card ring-1 ring-border">
                {brand === undefined ? (
                    <Icon name="banknote" className="size-3 text-muted-foreground" />
                ) : (
                    // oxlint-disable-next-line nextjs/no-img-element -- a bundled 12px brand logo in a fixed tile, as panel-kit draws it; next/image adds a loader for no gain
                    <img
                        src={logoUrl(brand)}
                        alt=""
                        width={12}
                        height={12}
                        decoding="async"
                        className="size-[78%] object-contain"
                    />
                )}
            </span>
            <span className="truncate">{METHOD[method]}</span>
        </span>
    );
}

export default function OrdersPage() {
    const rows = ordersList.map((order) => [
        <IdCell key="id" id={orderNo(order.number)} />,
        <DateCell key="date" day={order.placed.day === "today" ? "امروز" : "دیروز"} time={order.placed.time} />,
        <Badge key="status" tone={STATUS_TONE[order.status]}>
            {adminString(`OrderStatus.${order.status}`)}
        </Badge>,
        <Entity key="customer" name={order.customer.name} bottom={<Phone value={phoneOf(order.customer.name)} />} />,
        <MoneyCell key="total" value={order.total / 10} anchor bottom={`${num(ITEMS[order.number] ?? 1)} قلم`} />,
        <Badge key="payment" tone={PAYMENT[order.payment.state].tone} dot={false}>
            {PAYMENT[order.payment.state].label}
        </Badge>,
        <MethodCell key="method" method={order.payment.method} />,
    ]);
    return (
        <Page>
            <PageHeader title="سفارش‌ها" subtitle={`${num(orderTabs.all)} سفارش`}>
                <Overflow />
                <Primary>سفارش جدید</Primary>
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", orderTabs.all],
                    ["در انتظار پرداخت", orderTabs.pending],
                    ["در حال پردازش", orderTabs.processing],
                    ["در انتظار تأیید", orderTabs.onHold],
                    ["تکمیل‌شده", orderTabs.completed],
                ]}
                trailing={
                    <Btn variant="ghost" trailing="chevronDown" className="text-muted-foreground">
                        وضعیت‌های دیگر
                    </Btn>
                }
            />
            <Toolbar search="جست‌وجوی سفارش، مشتری، ایمیل یا کد رهگیری…" dates={["تاریخ ثبت", "تاریخ ارسال"]} />
            <GridCard pager={<Pager size={25} total={orderTabs.all} />}>
                <Table
                    select
                    more
                    columns={[
                        { label: "سفارش", width: 104 },
                        { label: "تاریخ", width: 100, sort: "down" },
                        { label: "وضعیت", width: 136 },
                        { label: "مشتری" },
                        { label: "مبلغ", width: 150 },
                        { label: "پرداخت", width: 150 },
                        { label: "روش پرداخت", width: 136 },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
