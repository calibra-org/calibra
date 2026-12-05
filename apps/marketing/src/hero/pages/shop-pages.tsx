import {
    Badge,
    Btn,
    CountTabs,
    DateCell,
    Entity,
    GridCard,
    Page,
    PageHeader,
    Pager,
    Primary,
    Slug,
    Table,
    type Tone,
    Toolbar,
} from "./kit";

/**
 * «صفحه‌ها» (`views/pages/list/pages-list.tsx`): the shop's own content pages, with
 * «صفحهٔ جدید», the five tabs, search, then title over address, status (and the unpublished-changes
 * dot), last update, and the row's design / open / menu icons.
 */

type PageStatus = "published" | "hidden" | "draft";

const STATUS: Record<PageStatus, { tone: Tone; label: string }> = {
    published: { tone: "success", label: "منتشرشده" },
    hidden: { tone: "warning", label: "پنهان" },
    draft: { tone: "neutral", label: "پیش‌نویس" },
};

const PAGES = [
    { title: "دربارهٔ ولتا", slug: "about", status: "published", changed: true, updated: "امروز" },
    { title: "تماس با ما", slug: "contact", status: "published", changed: false, updated: "دیروز" },
    { title: "پرسش‌های متداول", slug: "faq", status: "published", changed: false, updated: "۳ روز پیش" },
    { title: "شرایط گارانتی و بازگشت", slug: "warranty", status: "published", changed: true, updated: "۴ روز پیش" },
    { title: "راهنمای خرید لپ‌تاپ", slug: "laptop-buying-guide", status: "published", changed: false, updated: "۸ آذر" },
    { title: "جشنوارهٔ یلدا", slug: "yalda", status: "hidden", changed: false, updated: "۶ آذر" },
    { title: "قوانین و مقررات", slug: "terms", status: "published", changed: false, updated: "۱۲ آبان" },
    { title: "فروش ویژهٔ نوروز", slug: "nowruz", status: "draft", changed: false, updated: "۲ آبان" },
] as const satisfies readonly { status: PageStatus; [field: string]: unknown }[];

export default function ShopPagesPage() {
    const rows = PAGES.map((page) => [
        <Entity key="title" name={page.title} bottom={<Slug value={`/pages/${page.slug}`} />} />,
        <span key="status" className="inline-flex items-center gap-2">
            <Badge tone={STATUS[page.status].tone}>{STATUS[page.status].label}</Badge>
            {page.changed && <span className="size-1.5 rounded-full bg-changed" />}
        </span>,
        <DateCell key="updated" day={page.updated} />,
        <span key="actions" className="flex items-center justify-end gap-0.5">
            <Btn variant="ghost" size="icon-sm" icon="palette" className="text-muted-foreground" />
            <Btn
                variant="ghost"
                size="icon-sm"
                icon="externalLink"
                className={page.status === "published" ? "text-muted-foreground" : "invisible"}
            />
            <Btn variant="ghost" size="icon-sm" icon="more" className="text-muted-foreground" />
        </span>,
    ]);
    return (
        <Page>
            <PageHeader
                title="صفحه‌ها"
                subtitle="صفحه‌های خود فروشگاه: درباره ما، تماس، پرسش‌های متداول، قوانین و صفحه‌های کمپین. هر کدام را در Composer طراحی کنید."
            >
                <Primary>صفحهٔ جدید</Primary>
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", 8],
                    ["منتشرشده", 6],
                    ["پنهان", 1],
                    ["پیش‌نویس‌ها", 1],
                    ["سطل زباله", 0],
                ]}
            />
            <Toolbar search="جست‌وجو در عنوان یا نشانی…" filter={false} />
            <GridCard pager={<Pager size={20} total={8} />}>
                <Table
                    select
                    columns={[
                        { label: "صفحه" },
                        { label: "وضعیت", width: 200 },
                        { label: "به‌روزرسانی", width: 160, sort: "down" },
                        { width: 120, end: true },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
