import { catalog } from "./data";
import { Badge, CountTabs, Entity, Meter, MoneyCell, Page, PageHeader, Primary, Switch, Thumb, type Tone } from "./kit";
import { FallbackCard, LiteTable } from "./lite-table";

/**
 * «پیشنهادهای شگفت‌انگیز» (`views/marketing/deals/deals-view.tsx`): «افزودن پیشنهاد», the auto-fill
 * card, the status tabs, then the deals in display order: product, offer price over the struck
 * regular price, window, sold of cap, status and the on switch.
 */

type DealStatus = "live" | "scheduled" | "sold_out" | "ended";

const STATUS: Record<DealStatus, { tone: Tone; label: string }> = {
    live: { tone: "success", label: "فعال" },
    scheduled: { tone: "info", label: "زمان‌بندی‌شده" },
    sold_out: { tone: "warning", label: "تمام‌شده" },
    ended: { tone: "neutral", label: "پایان‌یافته" },
};

const DEALS = [
    { item: 0, price: 549_000_000, window: ["۲ روز دیگر", "از ۱۰ آذر"], sold: 34, cap: 50, status: "live" },
    { item: 1, price: 34_900_000, window: ["امشب ۲۴:۰۰", "از امروز"], sold: 18, cap: 30, status: "live" },
    { item: 5, price: 119_000_000, window: ["۱۶ آذر", "تا ۲۰ آذر"], sold: 0, cap: 20, status: "scheduled" },
    { item: 7, price: 4_290_000, window: ["دیروز", "از ۸ آذر"], sold: 40, cap: 40, status: "sold_out" },
    { item: 8, price: 26_900_000, window: ["۱۸ آذر", "تا ۲۵ آذر"], sold: 0, status: "scheduled" },
    { item: 4, price: 5_900_000, window: ["۵ آذر", "از ۱ آذر"], sold: 61, cap: 80, status: "ended" },
] as const satisfies readonly { status: DealStatus; [field: string]: unknown }[];

export default function DealsPage() {
    const rows = DEALS.map((deal) => {
        const item = catalog[deal.item];
        return [
            <span key="item" className="block w-64 min-w-0">
                <Entity media={<Thumb src={item?.art} />} name={item?.name ?? ""} bottom={<bdi dir="ltr">{item?.sku}</bdi>} />
            </span>,
            <MoneyCell key="price" value={deal.price} anchor compareAt={item?.price} />,
            <span key="window" className="flex min-w-0 flex-col tabular-nums">
                <span className={`truncate text-ui ${deal.status === "live" ? "text-warning" : "text-foreground"}`}>
                    {deal.window[0]}
                </span>
                <span className="truncate text-meta text-muted-foreground">{deal.window[1]}</span>
            </span>,
            <span key="sold" className="block w-40">
                <Meter used={deal.sold} cap={"cap" in deal ? deal.cap : undefined} />
            </span>,
            <Badge key="status" tone={STATUS[deal.status].tone}>
                {STATUS[deal.status].label}
            </Badge>,
            deal.status === "ended" ? (
                <Badge key="active" tone="neutral">
                    پایان‌یافته
                </Badge>
            ) : (
                <Switch key="active" />
            ),
        ];
    });
    return (
        <Page>
            <PageHeader
                title="پیشنهادهای شگفت‌انگیز"
                subtitle="کالاهایی که با قیمت ویژه، در بازهٔ زمانی و با سقف موجودی مشخص فروخته می‌شوند. ترتیب ردیف‌ها همان ترتیب نمایش در فروشگاه است."
            >
                <Primary>افزودن پیشنهاد</Primary>
            </PageHeader>
            <FallbackCard
                label="نمایش خودکار کالاهای تخفیف‌دار"
                hint="وقتی هیچ پیشنهادی فعال نیست، نوار پیشنهادهای صفحهٔ اصلی و صفحهٔ پیشنهادها کالاهای حراج امروز را نشان می‌دهند."
            />
            <CountTabs
                tabs={[
                    ["همه", 6],
                    ["فعال", 2],
                    ["زمان‌بندی‌شده", 2],
                    ["تمام‌شده", 1],
                    ["پایان‌یافته", 1],
                    ["غیرفعال", 0],
                ]}
            />
            <LiteTable
                columns={[
                    { label: "کالا" },
                    { label: "قیمت پیشنهاد" },
                    { label: "بازهٔ زمانی" },
                    { label: "فروش / سقف" },
                    { label: "وضعیت" },
                    { label: "روشن" },
                ]}
                rows={rows}
            />
        </Page>
    );
}
