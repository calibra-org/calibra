import type { ReactNode } from "react";

import type { PageGlyph } from "#/icons/page-glyphs";

import {
    Badge,
    Btn,
    Code,
    CountTabs,
    DateCell,
    GridCard,
    Icon,
    Meter,
    num,
    Page,
    PageHeader,
    Pager,
    Primary,
    Table,
    type Tone,
    toman,
    Toolbar,
} from "./kit";

/**
 * «کدهای تخفیف» (`views/coupons/list/coupons-list.tsx`): «خروجی CSV» and «افزودن کد تخفیف», the
 * seven tabs, the toolbar, then the grid: code chip, value with its type circle, conditions, usage
 * meter, expiry, created and status.
 */

type Kind = "percent" | "free_shipping" | "fixed_cart" | "fixed_product";
type Status = "active" | "scheduled" | "expired" | "disabled";

const KIND: Record<Kind, { icon: PageGlyph; circle: string; label: string }> = {
    percent: { icon: "percent", circle: "bg-info-subtle text-info", label: "درصدی" },
    free_shipping: { icon: "truck", circle: "bg-success-subtle text-success", label: "ارسال رایگان" },
    fixed_cart: { icon: "banknote", circle: "bg-muted text-muted-foreground", label: "مبلغ ثابت سبد" },
    fixed_product: { icon: "package", circle: "bg-muted text-muted-foreground", label: "مبلغ ثابت محصول" },
};

const STATUS: Record<Status, { tone: Tone; label: string }> = {
    active: { tone: "success", label: "فعال" },
    scheduled: { tone: "info", label: "زمان‌بندی‌شده" },
    expired: { tone: "danger", label: "منقضی‌شده" },
    disabled: { tone: "neutral", label: "غیرفعال" },
};

interface Coupon {
    code: string;
    kind: Kind;
    value?: ReactNode;
    rules: number;
    used: number;
    cap?: number;
    recent?: number;
    expires?: readonly [string, string];
    created: string;
    status: Status;
}

const COUPONS: readonly Coupon[] = [
    {
        code: "YALDA1405",
        kind: "percent",
        value: `${num(15)}٪`,
        rules: 2,
        used: 64,
        cap: 200,
        recent: 41,
        expires: ["۱۶ روز دیگر", "۳۰ آذر"],
        created: "امروز",
        status: "active",
    },
    { code: "FREESHIP", kind: "free_shipping", rules: 1, used: 212, recent: 23, created: "۸ آبان", status: "active" },
    {
        code: "VOLTA500",
        kind: "fixed_cart",
        value: toman(2_000_000),
        rules: 1,
        used: 38,
        cap: 100,
        recent: 6,
        expires: ["۲۹ روز دیگر", "۱۳ دی"],
        created: "دیروز",
        status: "active",
    },
    {
        code: "AIRPODS10",
        kind: "percent",
        value: `${num(10)}٪`,
        rules: 3,
        used: 17,
        cap: 50,
        recent: 4,
        expires: ["۲ روز دیگر", "۱۶ آذر"],
        created: "۴ روز پیش",
        status: "active",
    },
    {
        code: "BLACKFRIDAY",
        kind: "percent",
        value: `${num(20)}٪`,
        rules: 0,
        used: 0,
        cap: 300,
        expires: ["۹ روز دیگر", "۲۳ آذر"],
        created: "۵ آذر",
        status: "scheduled",
    },
    {
        code: "CHARGER-OFF",
        kind: "fixed_product",
        value: toman(1_000_000),
        rules: 1,
        used: 29,
        created: "۲ آذر",
        status: "disabled",
    },
    {
        code: "WELCOME",
        kind: "percent",
        value: `${num(5)}٪`,
        rules: 1,
        used: 147,
        recent: 12,
        created: "۱۴ مهر",
        status: "active",
    },
    {
        code: "MEHR1405",
        kind: "percent",
        value: `${num(12)}٪`,
        rules: 2,
        used: 96,
        cap: 100,
        expires: ["منقضی شد", "۳۰ مهر"],
        created: "۱ مهر",
        status: "expired",
    },
];

function ValueCell({ coupon }: { coupon: Coupon }) {
    const kind = KIND[coupon.kind];
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <span className={`grid size-6 shrink-0 place-items-center rounded-full ${kind.circle}`}>
                <Icon name={kind.icon} className="size-3.5" />
            </span>
            <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground text-ui tabular-nums">{coupon.value ?? kind.label}</span>
                {coupon.value !== undefined && <span className="truncate text-meta text-muted-foreground">{kind.label}</span>}
            </span>
        </span>
    );
}

function Expiry({ expires }: { expires?: Coupon["expires"] }) {
    if (expires === undefined) return <span className="text-muted-foreground">بدون انقضا</span>;
    const [relative, date] = expires;
    const tone = relative === "منقضی شد" ? "text-danger" : relative.startsWith(num(2)) ? "text-warning" : "text-foreground";
    return (
        <span className="flex min-w-0 flex-col tabular-nums">
            <span className={`truncate text-ui ${tone}`}>{relative}</span>
            <span className="truncate text-meta text-muted-foreground">{date}</span>
        </span>
    );
}

export default function CouponsPage() {
    const rows = COUPONS.map((coupon) => [
        <Code key="code" value={coupon.code} />,
        <ValueCell key="value" coupon={coupon} />,
        coupon.rules === 0 ? null : (
            <span key="rules" className="truncate text-muted-foreground text-ui tabular-nums">
                {num(coupon.rules)} شرط
            </span>
        ),
        <Meter
            key="usage"
            used={coupon.used}
            cap={coupon.cap}
            note={coupon.recent === undefined ? undefined : `${num(coupon.recent)} در ۷ روز`}
            tone={coupon.cap !== undefined && coupon.used / coupon.cap > 0.9 ? "bg-warning-dot" : "bg-control"}
        />,
        <Expiry key="expires" expires={coupon.expires} />,
        <DateCell key="created" day={coupon.created} />,
        <Badge key="status" tone={STATUS[coupon.status].tone}>
            {STATUS[coupon.status].label}
        </Badge>,
    ]);
    return (
        <Page>
            <PageHeader title="کدهای تخفیف" subtitle="ساخت، مدیریت و رصد عملکرد کدهای تخفیف فروشگاه.">
                <Btn icon="download">
                    خروجی <bdi lang="en">CSV</bdi>
                </Btn>
                <Primary>افزودن کد تخفیف</Primary>
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", 24],
                    ["فعال", 11],
                    ["زمان‌بندی‌شده", 2],
                    ["استفاده‌شده", 5],
                    ["غیرفعال", 3],
                    ["منقضی‌شده", 8],
                    ["حذف‌شده‌ها", 1],
                ]}
            />
            <Toolbar search="جست‌وجو در کد یا توضیحات…" />
            <GridCard pager={<Pager size={20} total={24} />}>
                <Table
                    select
                    more
                    columns={[
                        { label: "کد", width: 150 },
                        { label: "مقدار", width: 170 },
                        { label: "محدودیت‌ها", width: 100 },
                        { label: "استفاده" },
                        { label: "تاریخ انقضا", width: 120 },
                        { label: "تاریخ ساخت", width: 110, sort: "down" },
                        { label: "وضعیت", width: 120 },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
