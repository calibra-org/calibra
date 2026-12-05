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
 * - `statuses`: the 14-day order mix (67 orders) agrees with chapter 2's status tabs.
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

/** The storefront banner (PLAN §5 R2): the owner's photo lands in `public/art/`; `null` keeps the neutral placeholder. */
export const bannerArt: string | null = null;

/**
 * «دانه و دم»'s home page as the Composer canvas shows it (chapter 1): the banner's own words (the
 * shop's, not Raayti's), the header's menu and the products each home section lists.
 */
export const storefrontHome = {
    menu: ["قهوه", "ابزار دم", "ماگ و فنجان"],
    banner: { title: "قهوهٔ تازه‌برشت، هر هفته", sub: "از مزرعه تا فنجان شما، با ارسال به سراسر ایران", cta: "خرید قهوه" },
    /** «پیشنهاد شگفت‌انگیز» ends in this long (a fixed label, never a running clock). */
    dealsEndIn: "02:14:36",
    deals: ["capsules", "mug", "v60", "frenchPress"],
    bestSellers: ["coffee", "capsules", "frenchPress", "mug"],
} as const satisfies {
    menu: readonly string[];
    banner: { title: string; sub: string; cta: string };
    dealsEndIn: string;
    deals: readonly ProductKey[];
    bestSellers: readonly ProductKey[];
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
    coffee: { key: "coffee", name: "قهوهٔ اتیوپی ۲۵۰ گرمی", price: toman(560_000), units: 124 },
    capsules: { key: "capsules", name: "دمی‌لاته کپسولی", price: toman(390_000), units: 98 },
    frenchPress: { key: "frenchPress", name: "فرنچ‌پرس شیشه‌ای", price: toman(720_000), units: 61 },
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
    zahra: { name: "زهرا کاظمی", city: "قم" },
    hossein: { name: "حسین نوری", city: "کرج" },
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

/**
 * 14 days of revenue (Toman, millions) ending today, the revenue tile's sparkline; the last point is
 * today's revenue before the order.
 */
const REVENUE_MILLIONS = [31.2, 28.4, 35.6, 33.1, 38.9, 41.2, 36.4, 34.8, 39.5, 43.1, 40.2, 44.6, 42.0, 45.8];

const millions = (value: number) => Math.round(value * 1_000_000) * RIAL_PER_TOMAN;

const revenueBefore = REVENUE_MILLIONS.map(millions);
const revenueToday = revenueBefore.at(-1) ?? 0;
const revenueYesterday = revenueBefore.at(-2) ?? 0;

const ORDERS_SERIES = [26, 24, 29, 27, 31, 33, 30, 28, 32, 35, 33, 36, 32, 37];
const ordersToday = ORDERS_SERIES.at(-1) ?? 0;
/**
 * The fulfilment queue over the window. Its tile draws no sparkline (the overdue pill takes the
 * foot's width); only today's figure is read.
 */
const AWAITING_SERIES = [8, 9, 7, 10, 9, 11, 12, 10, 9, 11, 10, 12, 13, 11];
/** A slow climb with one dip: neighbours move by one, so the 72px sparkline reads as a trend, not noise. */
const NEW_CUSTOMERS_SERIES = [5, 5, 6, 6, 7, 7, 6, 6, 7, 7, 8, 8, 8, 9];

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
 * «سفارش‌ها بر اساس وضعیت», the 14-day mix (67 orders), largest first (the admin's slice order). The
 * hero no longer draws the status donut; this stays as the source chapter 2's `orderTabs` must agree
 * with (the pending, processing and completed counts), which the data test pins.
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

/** How an order was paid: the two live gateways, or cash on delivery (analysis 08 §0.2: no stub PSP). */
export type PaymentMethod = "zarinpal" | "zibal" | "cod";

/** The orders grid's payment states (`PaymentStatus.short.*` in the admin). */
export type PaymentState = "paid" | "awaiting_payment" | "awaiting_collection";

/** How each of the dashboard's recent orders was paid; #1045 is cash on delivery, still to collect. */
const RECENT_PAYMENTS: Readonly<Record<number, OrdersListRow["payment"]>> = {
    1047: { method: "zarinpal", state: "awaiting_payment" },
    1046: { method: "zarinpal", state: "paid" },
    1045: { method: "cod", state: "awaiting_collection" },
    1044: { method: "zibal", state: "paid" },
    1043: { method: "zarinpal", state: "paid" },
};

export interface OrdersListRow extends OrderSummary {
    payment: { method: PaymentMethod; state: PaymentState };
}

/**
 * Chapter 2's orders list: the eight newest orders, after the hero's story (#1048 paid and shipped,
 * so «تکمیل‌شده»). #1047–#1043 are the dashboard's recent orders, same customers, times, statuses and
 * totals; #1042 and #1041 come from the day before. The payment column tells the chapter's claims
 * apart: ZarinPal and Zibal paid online, and cash on delivery still to collect.
 */
export const ordersList: readonly OrdersListRow[] = [
    { ...incomingOrder, status: order1048.status.after, payment: { method: "zarinpal", state: "paid" } },
    ...recentOrders.map((order): OrdersListRow => ({ ...order, payment: RECENT_PAYMENTS[order.number] })),
    {
        number: 1042,
        customer: customers.zahra,
        placed: { day: "yesterday", time: "15:26" },
        status: "processing",
        total: toman(760_000),
        payment: { method: "zibal", state: "paid" },
    },
    {
        number: 1041,
        customer: customers.hossein,
        placed: { day: "yesterday", time: "12:09" },
        status: "completed",
        total: toman(1_120_000),
        payment: { method: "zarinpal", state: "paid" },
    },
];

/**
 * Order #1046 (نگار احمدی, شیراز), the one chapter 2 refunds: two glass French presses and two
 * boxes of capsules, Tipax shipping on top. One press arrived broken, so the shop refunds one
 * unit of that line through ZarinPal. Its lines plus shipping equal the dashboard's total.
 */
export const order1046 = {
    number: 1046,
    lines: [
        { product: products.frenchPress, quantity: 2 },
        { product: products.capsules, quantity: 2 },
    ] satisfies OrderLine[],
    shippingTotal: toman(130_000),
    gateway: "zarinpal",
    /** The line and quantity the refund picks. */
    refund: { product: "frenchPress", quantity: 1 },
} as const;

/** What the refund dialog sends back: one French press, Rial. */
export const order1046Refund = products.frenchPress.price * order1046.refund.quantity;
