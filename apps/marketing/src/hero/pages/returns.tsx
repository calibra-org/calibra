import { orderNo } from "#/mocks/dashboard-format";
import { returnsRequested } from "#/mocks/demo-shop";

import { people } from "./data";
import {
    Avatar,
    Badge,
    Btn,
    Count,
    CountTabs,
    DateCell,
    Entity,
    GridCard,
    IdCell,
    MoneyCell,
    num,
    Page,
    PageHeader,
    Phone,
    Search,
    Table,
    type Tone,
} from "./kit";

/**
 * «مرجوعی‌ها» (`views/returns/returns-list.tsx`): no header action, the seven status tabs, a lone
 * search, then the simple table (no checkboxes, no row menu) and the pager under the card. The two
 * awaiting review are the sidebar chip's; #1046's faulty earbuds are chapter 2's refund.
 */

type ReturnStatus = "requested" | "approved" | "received" | "refunded" | "rejected" | "cancelled";

const STATUS: Record<ReturnStatus, { tone: Tone; label: string }> = {
    requested: { tone: "warning", label: "در انتظار بررسی" },
    approved: { tone: "info", label: "تأیید شده" },
    received: { tone: "info", label: "دریافت شده" },
    refunded: { tone: "success", label: "بازپرداخت شده" },
    rejected: { tone: "danger", label: "رد شده" },
    cancelled: { tone: "neutral", label: "لغو شده" },
};

const RETURNS = [
    {
        no: 212,
        order: 1047,
        who: people.reza,
        items: 1,
        reason: "انصراف مشتری",
        status: "requested",
        refund: 38_900_000,
        day: "امروز",
        time: "11:20",
    },
    {
        no: 211,
        order: 1046,
        who: people.negar,
        items: 1,
        reason: "معیوب",
        status: "refunded",
        refund: 38_900_000,
        day: "امروز",
        time: "09:58",
    },
    {
        no: 210,
        order: 1039,
        who: people.kian,
        items: 1,
        reason: "مغایر با توضیحات",
        status: "requested",
        refund: 6_900_000,
        day: "دیروز",
        time: "18:44",
    },
    {
        no: 209,
        order: 1036,
        who: people.parisa,
        items: 2,
        reason: "کالای اشتباه",
        status: "received",
        refund: 1_850_000,
        day: "دیروز",
        time: "13:07",
    },
    {
        no: 208,
        order: 1031,
        who: people.omid,
        items: 1,
        reason: "آسیب‌دیده",
        status: "approved",
        refund: 24_900_000,
        day: "۳ روز پیش",
        time: "16:32",
    },
    {
        no: 207,
        order: 1027,
        who: people.elham,
        items: 1,
        reason: "انصراف مشتری",
        status: "rejected",
        refund: 565_000_000,
        day: "۵ روز پیش",
        time: "10:15",
    },
    {
        no: 206,
        order: 1022,
        who: people.zahra,
        items: 1,
        reason: "معیوب",
        status: "refunded",
        refund: 4_900_000,
        day: "۸ آذر",
        time: "12:41",
    },
    {
        no: 205,
        order: 1018,
        who: people.hossein,
        items: 1,
        reason: "سایر",
        status: "cancelled",
        refund: 29_500_000,
        day: "۶ آذر",
        time: "20:03",
    },
] as const satisfies readonly { status: ReturnStatus; [field: string]: unknown }[];

export default function ReturnsPage() {
    const rows = RETURNS.map((item) => [
        <IdCell key="no" id={orderNo(item.no).slice(1)} bottom={`سفارش ${orderNo(item.order)}`} />,
        <Entity
            key="who"
            media={<Avatar name={item.who.name} />}
            name={item.who.name}
            strong={false}
            bottom={<Phone value={item.who.phone} />}
        />,
        <Count key="items" value={item.items} unit="قلم" emphasis={false} />,
        <span key="reason" className="block truncate text-foreground">
            {item.reason}
        </span>,
        <Badge key="status" tone={STATUS[item.status].tone}>
            {STATUS[item.status].label}
        </Badge>,
        <MoneyCell key="refund" value={item.refund} />,
        <DateCell key="date" day={item.day} time={item.time} />,
    ]);
    return (
        <Page>
            <PageHeader title="مرجوعی‌ها" subtitle="درخواست‌های مرجوعی مشتری‌ها را بررسی، تأیید و بازپرداخت کنید." />
            <CountTabs
                tabs={[
                    ["همه", 38],
                    ["در انتظار بررسی", returnsRequested],
                    ["تأییدشده", 1],
                    ["دریافت‌شده", 1],
                    ["بازپرداخت‌شده", 27],
                    ["ردشده", 4],
                    ["لغو به‌دست مشتری", 3],
                ]}
            />
            <div className="flex shrink-0 items-center gap-2">
                <Search placeholder="جستجوی شمارهٔ مرجوعی یا سفارش" />
            </div>
            <GridCard>
                <Table
                    columns={[
                        { label: "مرجوعی", width: 128 },
                        { label: "مشتری" },
                        { label: "اقلام", width: 80 },
                        { label: "دلیل", width: 140 },
                        { label: "وضعیت", width: 132 },
                        { label: "بازپرداخت", width: 150 },
                        { label: "تاریخ درخواست", width: 128, sort: "down" },
                    ]}
                    rows={rows}
                />
            </GridCard>
            <div className="flex shrink-0 items-center justify-center gap-3 text-ui">
                <Btn variant="disabled">قبلی</Btn>
                <span className="text-muted-foreground tabular-nums">
                    {num(1)} / {num(2)}
                </span>
                <Btn>بعدی</Btn>
            </div>
        </Page>
    );
}
