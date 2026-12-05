import { people } from "./data";
import {
    Avatar,
    Badge,
    Count,
    CountTabs,
    DateCell,
    Entity,
    GridCard,
    Icon,
    MoneyCell,
    Page,
    PageHeader,
    Pager,
    Phone,
    Primary,
    Table,
    Toolbar,
} from "./kit";

/**
 * «مشتری‌ها» (`views/customers/list/customers-list.tsx`): «افزودن مشتری», the eight tabs, the toolbar
 * with «عضو از» and «آخرین سفارش», then the grid's default columns, newest member first. The row
 * actions are hover-only, as in the panel.
 */

const CUSTOMERS = [
    { who: people.sara, orders: 6, spent: 812_400_000, last: "امروز", since: "امروز", status: "active" },
    { who: people.kian, orders: 1, spent: 6_900_000, last: "امروز", since: "امروز", status: "guest" },
    { who: people.reza, orders: 3, spent: 132_600_000, last: "امروز", since: "دیروز", status: "active" },
    { who: people.negar, orders: 4, spent: 98_150_000, last: "امروز", since: "۳ روز پیش", status: "active" },
    { who: people.amir, orders: 2, spent: 214_300_000, last: "دیروز", since: "۵ روز پیش", status: "active" },
    { who: people.maryam, orders: 9, spent: 386_700_000, last: "دیروز", since: "۲ آذر", status: "active" },
    { who: people.parisa, orders: 0, spent: 0, last: "", since: "۲۸ آبان", status: "active" },
    { who: people.ali, orders: 5, spent: 641_800_000, last: "دیروز", since: "۲۴ آبان", status: "active" },
    { who: people.omid, orders: 1, spent: 1_850_000, last: "۱۹ آبان", since: "۱۹ آبان", status: "suspended" },
] as const;

const STATUS = {
    active: { tone: "success", label: "فعال" },
    guest: { tone: "neutral", label: "مهمان" },
    suspended: { tone: "danger", label: "تعلیق‌شده" },
} as const;

export default function CustomersPage() {
    const rows = CUSTOMERS.map((row) => [
        <Entity key="who" media={<Avatar name={row.who.name} />} name={row.who.name} bottom={<Phone value={row.who.phone} />} />,
        <Count key="orders" value={row.orders} />,
        <MoneyCell key="spent" value={row.spent} />,
        row.last === "" ? null : <DateCell key="last" day={row.last} />,
        <DateCell key="since" day={row.since} />,
        <Badge key="status" tone={STATUS[row.status].tone}>
            {STATUS[row.status].label}
        </Badge>,
        <span
            key="actions"
            className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100"
        >
            <span className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                <Icon name="arrowUpRight" className="size-3.5" />
            </span>
            <span className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                <Icon name="more" className="size-3.5" />
            </span>
        </span>,
    ]);
    return (
        <Page>
            <PageHeader title="مشتری‌ها" subtitle="مدیریت پروفایل، آدرس‌ها، برچسب‌ها، یادداشت‌ها و دسته‌بندی‌ها.">
                <Primary>افزودن مشتری</Primary>
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", 340],
                    ["دارای حساب کاربری", 271],
                    ["مهمان", 69],
                    ["پرخرید", 42],
                    ["جدید", 18],
                    ["غیرفعال", 57],
                    ["بدون آدرس", 23],
                    ["حذف‌شده‌ها", 4],
                ]}
            />
            <Toolbar search="جستجوی نام، ایمیل، تلفن، کد ملی، شهر یا کد پستی…" dates={["عضو از", "آخرین سفارش"]} />
            <GridCard pager={<Pager size={20} total={340} />}>
                <Table
                    select
                    columns={[
                        { label: "مشتری" },
                        { label: "سفارش‌ها", width: 90 },
                        { label: "مجموع خرید", width: 170 },
                        { label: "آخرین سفارش", width: 130 },
                        { label: "عضو از", width: 130, sort: "down" },
                        { label: "وضعیت حساب", width: 120 },
                        { width: 72, end: true },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
