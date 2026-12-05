import type { ReactNode } from "react";

import { topProducts } from "#/mocks/demo-shop";

import { Btn, Card, Icon, IsolatedText, num, Page, PageHeader, Segmented, StatCard, tomanDigits } from "./kit";

/**
 * «تحلیل و گزارش» → «بررسی اجمالی» (`views/analytics/overview/overview-view.tsx`): the header, the
 * report links, the range and comparison toolbar, the five KPI tiles (comparison off, so the delta
 * row is reserved and empty), the two area charts and the two leaderboards, for the last 30 days.
 * The charts are drawn as the recharts plot draws them: one `--chart-1` line over a fading fill,
 * horizontal grid lines only, ticks in 11px `text-faint`.
 */

const REPORTS = [
    "بررسی اجمالی",
    "درآمد",
    "سفارش‌ها",
    "محصولات",
    "دسته‌بندی‌ها",
    "کدهای تخفیف",
    "مالیات",
    "موجودی انبار",
    "مخاطبان",
    "پیشنهادها",
    "نقشهٔ سفارش‌ها",
];

/** Orders per day, 15 Aban to 14 Azar (30 days, 342 orders). */
const ORDERS = [8, 9, 7, 10, 12, 11, 9, 8, 10, 13, 12, 11, 14, 12, 10, 9, 11, 13, 15, 12, 11, 10, 12, 14, 13, 12, 11, 13, 14, 12];

/** Net sales per day, million Toman. */
const SALES = [
    400, 460, 340, 540, 640, 520, 440, 360, 500, 680, 620, 560, 740, 640, 520, 440, 580, 700, 820, 620, 540, 500, 600, 760, 700,
    640, 560, 680, 800, 660,
];

const X_TICKS = ["۱۵ آبان", "۲۲ آبان", "۲۹ آبان", "۷ آذر", "۱۴ آذر"];

const W = 600;
const H = 220;

function AreaPlot({ id, values, top, ticks }: { id: string; values: readonly number[]; top: number; ticks: readonly string[] }) {
    const step = W / (values.length - 1);
    const points = values.map((value, index) => `${(index * step).toFixed(1)},${(H - (value / top) * H).toFixed(1)}`);
    const line = `M${points.join("L")}`;
    return (
        <div className="flex flex-col gap-1.5 px-2 pb-3">
            <div className="relative flex h-[220px]">
                <div className="flex w-18 shrink-0 flex-col justify-between whitespace-nowrap pe-2 text-end text-[11px] text-faint tabular-nums">
                    {[...ticks].reverse().map((tick) => (
                        <span key={tick} className="-translate-y-1/2 first:translate-y-0 last:-translate-y-full">
                            {tick}
                        </span>
                    ))}
                </div>
                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="min-w-0 flex-1 text-chart-1 rtl:-scale-x-100"
                >
                    <defs>
                        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor="currentColor" stopOpacity="0.12" />
                            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                        </linearGradient>
                    </defs>
                    {[0, 0.25, 0.5, 0.75, 1].map((at) => (
                        <line
                            key={at}
                            x1="0"
                            x2={W}
                            y1={at * H}
                            y2={at * H}
                            className="stroke-chart-grid"
                            strokeWidth="1"
                            vectorEffect="non-scaling-stroke"
                        />
                    ))}
                    <path d={`${line}L${W},${H}L0,${H}Z`} fill={`url(#${id})`} />
                    <path
                        d={line}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                    />
                </svg>
            </div>
            <div className="ms-18 flex justify-between text-[11px] text-faint tabular-nums">
                {X_TICKS.map((tick) => (
                    <span key={tick}>{tick}</span>
                ))}
            </div>
        </div>
    );
}

function ChartCard({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="px-4 pt-3.5 pb-2 font-semibold text-body">{title}</div>
            {children}
        </div>
    );
}

function Leaderboard({ title, rows }: { title: string; rows: readonly (readonly [string, number])[] }) {
    return (
        <Card title={title}>
            <ol className="flex flex-col gap-2">
                {rows.map(([name, units], index) => (
                    <li key={name} className="flex items-center justify-between gap-3 text-ui">
                        <span className="flex min-w-0 items-center gap-2">
                            <span className="grid size-5 shrink-0 place-items-center rounded bg-muted text-micro text-muted-foreground tabular-nums">
                                {num(index + 1)}
                            </span>
                            <span className="truncate">
                                <IsolatedText text={name} />
                            </span>
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                            {num(units)} <span className="font-normal text-meta text-muted-foreground">فروش</span>
                        </span>
                    </li>
                ))}
            </ol>
        </Card>
    );
}

export default function AnalyticsPage() {
    const ordersTotal = ORDERS.reduce((sum, value) => sum + value, 0);
    const netSales = SALES.reduce((sum, value) => sum + value, 0) * 1_000_000;
    return (
        <Page gap="gap-4">
            <div className="flex shrink-0 flex-col gap-3">
                <PageHeader
                    title="بررسی اجمالی"
                    subtitle="فروش، سفارش‌ها و پرفروش‌ترین محصولات و دسته‌بندی‌های این بازه در یک نگاه."
                />
                <div className="-mx-4 border-border border-b px-4">
                    <div className="relative -mb-px flex gap-1 overflow-hidden">
                        {REPORTS.map((label, index) => (
                            <span
                                key={label}
                                className={`relative inline-flex h-9 shrink-0 items-center whitespace-nowrap px-2.5 font-medium text-ui ${
                                    index === 0
                                        ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {label}
                            </span>
                        ))}
                    </div>
                </div>
            </div>
            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                <span className="inline-flex h-7 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-ui">
                    <Icon name="calendar" className="size-3.5 text-muted-foreground" />
                    <span className="font-medium">۳۰ روز اخیر</span>
                    <span className="h-4 w-px bg-border" />
                    <span className="truncate text-muted-foreground tabular-nums">۱۵ آبان – ۱۴ آذر</span>
                    <Icon name="chevronDown" className="size-3.5 text-faint" />
                </span>
                <span className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="flex items-center gap-2">
                        <span className="text-meta text-muted-foreground">مقایسه</span>
                        <Segmented items={["بدون", "دوره قبل", "سال قبل"]} />
                    </span>
                    <span className="flex items-center gap-2">
                        <span className="text-meta text-muted-foreground">نمایش</span>
                        <Segmented items={["روزانه", "هفتگی", "ماهانه"]} />
                    </span>
                    <span className="flex items-center gap-1">
                        <span className="text-faint text-meta tabular-nums">به‌روزرسانی ۲ دقیقه پیش</span>
                        <Btn variant="secondary" size="icon-sm" icon="refresh" />
                    </span>
                </span>
            </div>
            <div className="@container shrink-0">
                <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-5">
                    <StatCard label="فروش کل" icon="wallet" value={tomanDigits(Math.round(netSales * 1.06))} unit="تومان" />
                    <StatCard label="فروش خالص" icon="trendingUp" value={tomanDigits(netSales)} unit="تومان" />
                    <StatCard label="سفارش‌ها" icon="receipt" value={num(ordersTotal)} />
                    <StatCard label="محصولات فروخته‌شده" icon="package" value={num(486)} />
                    <StatCard label="تنوع‌های فروخته‌شده" icon="boxes" value={num(212)} />
                </div>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-4">
                <ChartCard title="سفارش‌ها">
                    <AreaPlot id="hx-plot-orders" values={ORDERS} top={20} ticks={["۰", "۵", "۱۰", "۱۵", "۲۰"]} />
                </ChartCard>
                <ChartCard title="فروش خالص">
                    <AreaPlot
                        id="hx-plot-sales"
                        values={SALES}
                        top={1000}
                        ticks={["۰", "۲۵۰ میلیون", "۵۰۰ میلیون", "۷۵۰ میلیون", "۱ میلیارد"]}
                    />
                </ChartCard>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-4">
                <Leaderboard
                    title="محصولات برتر"
                    rows={topProducts.map((product) => [product.name, product.units * 2] as const)}
                />
                <Leaderboard
                    title="دسته‌بندی‌های برتر"
                    rows={[
                        ["گوشی موبایل", 141],
                        ["صوتی", 118],
                        ["لوازم جانبی", 96],
                        ["لپ‌تاپ", 82],
                        ["ساعت هوشمند", 49],
                    ]}
                />
            </div>
        </Page>
    );
}
