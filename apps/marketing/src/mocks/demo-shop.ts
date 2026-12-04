/**
 * «دانه و دم», the demo shop behind the hero and every product shot: one coherent, frozen data set
 * (PLAN §4 P2.1). Values are plain numbers; components format them through `@raayti/shared/format`
 * and `#/lib/format` (money is stored BASE-minor, Rial, as in the product, and rendered in Toman).
 * Times are shop-relative labels («امروز، ۱۰:۴۲»), never a clock read and never a year, so the page
 * stays static and never dates itself.
 *
 * What each value is there to prove (the claims a visitor reads off the hero, analysis 08):
 * - `kpis` (before → after): an order placed online moves today's count, today's Toman revenue and
 *   the fulfilment queue at once; revenue after = before + order #1048's total, and every delta is
 *   computed from yesterday's (or last week's) figure, never typed by hand.
 * - `trend`: 14 days of revenue against the previous 14; today's point is the KPI's revenue.
 * - `statuses`: the 14-day order mix (the donut) agrees with chapter 2's status tabs.
 * - `recentOrders`: Persian names across Iranian cities, Toman totals, the admin's own statuses.
 * - `topProducts`: a specialty coffee + homeware catalogue, one best seller running low on stock.
 * - `order1048`: the order the story follows: paid through ZarinPal, shipped with Tipax, the
 *   customer told by a Kavenegar SMS. Its total is the sum of its lines (2 × 560,000 + 720,000).
 */

/** Rial per Toman: amounts below are Rial (BASE-minor), the way the API stores them. */
export const RIAL_PER_TOMAN = 10;

/** Toman → stored Rial, so the data reads in the unit a shop owner thinks in. */
const toman = (value: number) => value * RIAL_PER_TOMAN;

export type OrderStatus = "pending" | "processing" | "completed" | "cancelled";

export type ProductKey = "coffee" | "capsules" | "frenchPress" | "mug" | "v60";

/** A value the story changes: what the calm dashboard shows, and what it shows once the order lands. */
export interface BeforeAfter<T> {
    before: T;
    after: T;
}

export const shop = {
    name: "دانه و دم",
    host: "danehodam.raayti.com",
    /** The owner, as the top bar's avatar initial shows her (فاطمه). */
    ownerInitial: "ف",
} as const;

/**
 * The demo's "today", a constant (no clock): the dashboard subtitle prints it without a year
 * (README decision, 11 §5.11), so the page never ages.
 */
export const today = { weekday: "سه‌شنبه", day: 14, month: "آذر" } as const;

/** Product art (PLAN §5 R1): the owner's photos land in `public/art/products/`; `null` keeps the neutral placeholder. */
export const productArt: Readonly<Record<ProductKey, string | null>> = {
    coffee: null,
    capsules: null,
    frenchPress: null,
    mug: null,
    v60: null,
};

export interface Product {
    key: ProductKey;
    name: string;
    /** Unit price, Rial. */
    price: number;
    /** Units sold in the dashboard's 14-day window. */
    units: number;
    /** Units left in stock; set only when the shop is running low. */
    stockLeft?: number;
}

export const products: Readonly<Record<ProductKey, Product>> = {
    coffee: { key: "coffee", name: "قهوهٔ اسپشیالتی اتیوپی ۲۵۰ گرمی", price: toman(560_000), units: 124 },
    capsules: { key: "capsules", name: "دمی‌لاته کپسولی", price: toman(390_000), units: 98 },
    frenchPress: { key: "frenchPress", name: "فرنچ‌پرس شیشه‌ای ۶۰۰ میلی‌لیتری", price: toman(720_000), units: 61 },
    mug: { key: "mug", name: "ماگ سرامیکی دست‌ساز", price: toman(340_000), units: 54, stockLeft: 3 },
    v60: { key: "v60", name: "فیلتر کاغذی V60", price: toman(180_000), units: 47 },
};

/** «پرفروش‌ترین محصولات», best seller first. */
export const topProducts: readonly Product[] = [
    products.coffee,
    products.capsules,
    products.frenchPress,
    products.mug,
    products.v60,
];

/** How many of the best sellers are running low (the card's footer line). */
export const lowStockBestsellers = topProducts.filter((product) => product.stockLeft !== undefined).length;

export interface Customer {
    name: string;
    city: string;
}

export const customers = {
    sara: { name: "سارا محمدی", city: "تهران" },
    reza: { name: "رضا کریمی", city: "اصفهان" },
    negar: { name: "نگار احمدی", city: "شیراز" },
    amir: { name: "امیر حسینی", city: "مشهد" },
    maryam: { name: "مریم رضایی", city: "تبریز" },
    ali: { name: "علی موسوی", city: "رشت" },
} as const satisfies Record<string, Customer>;

/** A shop-relative time label: which day, and the time with Persian digits. */
export interface ShopTime {
    day: "today" | "yesterday";
    /** `HH:mm`, ASCII digits; formatted to Persian at render. */
    time: string;
}

export interface OrderSummary {
    number: number;
    customer: Customer;
    placed: ShopTime;
    status: OrderStatus;
    /** Grand total, Rial. */
    total: number;
}

export interface OrderLine {
    product: Product;
    quantity: number;
}

/** The order the story follows: it arrives, gets paid, ships and the customer gets an SMS. */
export const order1048 = {
    number: 1048,
    customer: customers.sara,
    /** Masked, as the admin shows a phone in a list; rendered LTR inside `<bdi>`. */
    phone: "۰۹۱۲•••۴۵۶۷",
    placed: { day: "today", time: "10:42" } satisfies ShopTime,
    lines: [
        { product: products.coffee, quantity: 2 },
        { product: products.frenchPress, quantity: 1 },
    ] satisfies OrderLine[],
    /** Shipping is free on this order. */
    shippingTotal: 0,
    payment: { provider: "zarinpal", time: "10:43" },
    shipping: { carrier: "tipax", estimate: "۱ تا ۳ روز کاری", tracking: "4821309755", time: "10:51" },
    sms: { provider: "kavenegar" },
    status: { before: "processing", after: "completed" } satisfies BeforeAfter<OrderStatus>,
} as const;

/** Sum of an order's lines, Rial. */
export function linesTotal(lines: readonly OrderLine[]): number {
    return lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
}

/** Order #1048's grand total: its lines plus shipping (free). */
export const order1048Total = linesTotal(order1048.lines) + order1048.shippingTotal;

/** Units in order #1048 (the items section's count chip). */
export const order1048Units = order1048.lines.reduce((sum, line) => sum + line.quantity, 0);

/**
 * «سفارش‌های اخیر», newest first. Before the story the card lists #1047–#1043; #1048 lands on top
 * at S2 and pushes #1043 out of the card's five rows.
 */
export const recentOrders: readonly OrderSummary[] = [
    { number: 1047, customer: customers.reza, placed: { day: "today", time: "10:05" }, status: "pending", total: toman(620_000) },
    {
        number: 1046,
        customer: customers.negar,
        placed: { day: "today", time: "09:31" },
        status: "completed",
        total: toman(2_350_000),
    },
    {
        number: 1045,
        customer: customers.amir,
        placed: { day: "yesterday", time: "21:18" },
        status: "processing",
        total: toman(980_000),
    },
    {
        number: 1044,
        customer: customers.maryam,
        placed: { day: "yesterday", time: "19:02" },
        status: "completed",
        total: toman(410_000),
    },
    {
        number: 1043,
        customer: customers.ali,
        placed: { day: "yesterday", time: "17:40" },
        status: "completed",
        total: toman(1_260_000),
    },
];

/** The new row S2 inserts at the top of «سفارش‌های اخیر». */
export const incomingOrder: OrderSummary = {
    number: order1048.number,
    customer: order1048.customer,
    placed: order1048.placed,
    status: order1048.status.before,
    total: order1048Total,
};

/** 14 days of revenue (Toman, millions) ending today; the last point is today's revenue before the order. */
const TREND_MILLIONS = [31.2, 28.4, 35.6, 33.1, 38.9, 41.2, 36.4, 34.8, 39.5, 43.1, 40.2, 44.6, 42.0, 45.8];
/** The 14 days before them, the dashed comparison line. */
const PREVIOUS_MILLIONS = [27.5, 30.1, 29.4, 32.8, 31.0, 34.2, 33.5, 30.9, 35.1, 36.0, 34.4, 37.2, 38.1, 36.6];

const millions = (value: number) => Math.round(value * 1_000_000) * RIAL_PER_TOMAN;

const revenueBefore = TREND_MILLIONS.map(millions);
const revenueToday = revenueBefore.at(-1) ?? 0;
const revenueYesterday = revenueBefore.at(-2) ?? 0;

/** «روند فروش»: this window and the previous one, Rial per day; `after` lifts today by order #1048. */
export const trend = {
    /** Day of the month (آذر) for each point: the 14 days ending today. */
    days: Array.from({ length: TREND_MILLIONS.length }, (_, index) => today.day - TREND_MILLIONS.length + 1 + index),
    current: {
        before: revenueBefore,
        after: [...revenueBefore.slice(0, -1), revenueToday + order1048Total],
    } satisfies BeforeAfter<number[]>,
    previous: PREVIOUS_MILLIONS.map(millions),
} as const;

/** Window totals for the trend card's headline figure and its change against the previous window. */
export const trendTotals = {
    current: {
        before: trend.current.before.reduce((sum, value) => sum + value, 0),
        after: trend.current.after.reduce((sum, value) => sum + value, 0),
    },
    previous: trend.previous.reduce((sum, value) => sum + value, 0),
} as const;

const ORDERS_SERIES = [26, 24, 29, 27, 31, 33, 30, 28, 32, 35, 33, 36, 32, 37];
const ordersToday = ORDERS_SERIES.at(-1) ?? 0;
const AWAITING_SERIES = [8, 9, 7, 10, 9, 11, 12, 10, 9, 11, 10, 12, 13, 11];
const NEW_CUSTOMERS_SERIES = [5, 4, 6, 7, 5, 8, 6, 7, 9, 6, 8, 7, 6, 9];

export interface CountKpi {
    value: BeforeAfter<number>;
    /** The figure the delta compares against (yesterday, or the same day last week). */
    comparison: number;
    series: BeforeAfter<number[]>;
}

const steady = (series: number[]): BeforeAfter<number[]> => ({ before: series, after: series });
const lifted = (series: number[], last: number): BeforeAfter<number[]> => ({
    before: series,
    after: [...series.slice(0, -1), last],
});

/**
 * The four KPI tiles. `awaitingShipment` has a middle value: the new order joins the queue at S3
 * (۱۱ → ۱۲) and leaves it again once shipped at S6 (۱۲ → ۱۱), so its `after` equals its `before`.
 * New customers do not move: Sara has ordered before.
 */
export const kpis = {
    ordersToday: {
        value: { before: ordersToday, after: ordersToday + 1 },
        comparison: ORDERS_SERIES.at(-2) ?? 0,
        series: lifted(ORDERS_SERIES, ordersToday + 1),
    },
    revenueToday: {
        value: { before: revenueToday, after: revenueToday + order1048Total },
        comparison: revenueYesterday,
        series: lifted(revenueBefore, revenueToday + order1048Total),
    },
    awaitingShipment: {
        value: { before: AWAITING_SERIES.at(-1) ?? 0, after: AWAITING_SERIES.at(-1) ?? 0 },
        /** The queue while #1048 waits in it (S3 → S6). */
        peak: (AWAITING_SERIES.at(-1) ?? 0) + 1,
        /** Orders waiting more than two days (the tile's warning pill). */
        overdue: 2,
        series: steady(AWAITING_SERIES),
    },
    newCustomers: {
        value: { before: NEW_CUSTOMERS_SERIES.at(-1) ?? 0, after: NEW_CUSTOMERS_SERIES.at(-1) ?? 0 },
        comparison: 6,
        series: steady(NEW_CUSTOMERS_SERIES),
    },
} as const;

/** A KPI's change against its comparison, in percent units (12.5 → +12.5%), as the admin computes it. */
export function deltaPercent(value: number, comparison: number): number {
    return comparison === 0 ? 0 : (value / comparison - 1) * 100;
}

/** Processing orders: the sidebar's «سفارش‌ها» chip, which follows the queue (۱۱ → ۱۲ → ۱۱). */
export const processingChip = {
    before: kpis.awaitingShipment.value.before,
    peak: kpis.awaitingShipment.peak,
    after: kpis.awaitingShipment.value.after,
} as const;

/** Open return requests: the sidebar's «مرجوعی‌ها» chip. */
export const returnsRequested = 2;

/**
 * «سفارش‌ها بر اساس وضعیت», the 14-day mix, largest first (the admin's slice order). Its total is
 * the donut's centre figure.
 */
export const statuses: readonly { key: OrderStatus; count: number }[] = [
    { key: "completed", count: 48 },
    { key: "processing", count: 11 },
    { key: "pending", count: 6 },
    { key: "cancelled", count: 2 },
];

export const statusTotal = statuses.reduce((sum, slice) => sum + slice.count, 0);

/**
 * Chapter 2's orders-list tabs (all time): همه / در انتظار پرداخت / در حال پردازش / در انتظار تأیید
 * / تکمیل‌شده. The pending, processing and completed tabs agree with the donut.
 */
export const orderTabs = { all: 78, pending: 6, processing: 11, onHold: 2, completed: 48 } as const;

/** The toast that announces #1048 (S1). */
export const toast = {
    title: "سفارش جدید",
} as const;

/**
 * Order #1048's history in the preview, newest first (the admin's order). `before` is what the panel
 * shows when it opens; `added` lands on top at S5d.
 */
export const timeline = {
    before: [
        { status: "processing", time: order1048.payment.time, note: "پرداخت موفق · زرین‌پال" },
        { status: "pending", time: order1048.placed.time, note: "ثبت سفارش" },
    ],
    added: {
        status: "completed",
        time: order1048.shipping.time,
        note: "ارسال شد · تیپاکس",
        sms: "پیامک کد رهگیری برای مشتری فرستاده شد · کاوه‌نگار",
    },
} as const satisfies {
    before: readonly { status: OrderStatus; time: string; note: string }[];
    added: { status: OrderStatus; time: string; note: string; sms: string };
};
