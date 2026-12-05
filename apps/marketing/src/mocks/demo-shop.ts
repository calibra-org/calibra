/**
 * «ولتا», the demo shop behind the hero and every product shot: one coherent, frozen data set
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
 * - `topProducts`: a consumer-electronics catalogue (the orange iPhone 17 Pro first, then laptops, audio,
 *   wearables, chargers), one
 *   best seller running low on stock.
 * - `order1048`: the order the story follows: paid through ZarinPal, shipped with Tipax, the
 *   customer told by a Kavenegar SMS. Its total is the sum of its lines (565,000,000 + 6,900,000).
 */

/** Rial per Toman: amounts below are Rial (BASE-minor), the way the API stores them. */
export const RIAL_PER_TOMAN = 10;

/** Toman → stored Rial, so the data reads in the unit a shop owner thinks in. */
const toman = (value: number) => value * RIAL_PER_TOMAN;

export type OrderStatus = "pending" | "processing" | "completed" | "cancelled";

export type ProductKey = "phone" | "earbuds" | "laptop" | "watch" | "charger";

/** A value the story changes: what the calm dashboard shows, and what it shows once the order lands. */
export interface BeforeAfter<T> {
    before: T;
    after: T;
}

export const shop = {
    name: "ولتا",
    host: "volta.raayti.com",
    /** The owner, as the top bar's avatar initial shows him (محمد). */
    ownerInitial: "م",
} as const;

/**
 * The demo's "today", a constant (no clock): the dashboard subtitle prints it without a year
 * (README decision, 11 §5.11), so the page never ages.
 */
export const today = { weekday: "سه‌شنبه", day: 14, month: "آذر" } as const;

/**
 * Product photos (PLAN §5 R1) in `public/art/products/`: 400px WebP crops of the research cache's
 * electronics photos (the owner's call, 2026-12-05); `null` keeps the neutral placeholder.
 */
export const productArt: Readonly<Record<ProductKey, string | null>> = {
    phone: "/art/products/phone.webp",
    earbuds: "/art/products/earbuds.webp",
    laptop: "/art/products/laptop.webp",
    watch: "/art/products/watch.webp",
    charger: "/art/products/charger.webp",
};

/** The storefront banner (PLAN §5 R2): the owner's photo lands in `public/art/`; `null` keeps the neutral placeholder. */
export const bannerArt: string | null = null;

/**
 * «ولتا»'s home page as the Composer canvas shows it (chapter 1): the banner's own words (the
 * shop's, not Raayti's), the header's menu and the products each home section lists.
 */
export const storefrontHome = {
    menu: ["موبایل", "لپ‌تاپ", "لوازم جانبی"],
    banner: { title: "گوشی و لپ‌تاپ اصل، با گارانتی", sub: "ارسال سریع به سراسر ایران و ۷ روز ضمانت بازگشت", cta: "خرید گوشی" },
    /** «پیشنهاد شگفت‌انگیز» ends in this long (a fixed label, never a running clock). */
    dealsEndIn: "02:14:36",
    deals: ["earbuds", "watch", "charger", "laptop"],
    bestSellers: ["phone", "earbuds", "laptop", "watch"],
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
    phone: { key: "phone", name: "گوشی آیفون ۱۷ پرو", price: toman(565_000_000), units: 64 },
    earbuds: { key: "earbuds", name: "هدفون بی‌سیم ایرپاد ۴", price: toman(38_900_000), units: 58 },
    laptop: { key: "laptop", name: "لپ‌تاپ ایسر اسپایر ۱۵", price: toman(179_000_000), units: 41 },
    watch: { key: "watch", name: "ساعت هوشمند ردمی واچ ۵", price: toman(24_900_000), units: 33, stockLeft: 3 },
    charger: { key: "charger", name: "شارژر ۴۵ وات انکر", price: toman(6_900_000), units: 29 },
};

/** «پرفروش‌ترین محصولات», best seller first. */
export const topProducts: readonly Product[] = [
    products.phone,
    products.earbuds,
    products.laptop,
    products.watch,
    products.charger,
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
    phone: "۰۹۱۲****۵۶۷",
    placed: { day: "today", time: "10:42" } satisfies ShopTime,
    lines: [
        { product: products.phone, quantity: 1 },
        { product: products.charger, quantity: 1 },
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
    {
        number: 1047,
        customer: customers.reza,
        placed: { day: "today", time: "10:05" },
        status: "pending",
        total: toman(38_900_000),
    },
    {
        number: 1046,
        customer: customers.negar,
        placed: { day: "today", time: "09:31" },
        status: "completed",
        total: toman(78_190_000),
    },
    {
        number: 1045,
        customer: customers.amir,
        placed: { day: "yesterday", time: "21:18" },
        status: "processing",
        total: toman(179_000_000),
    },
    {
        number: 1044,
        customer: customers.maryam,
        placed: { day: "yesterday", time: "19:02" },
        status: "completed",
        total: toman(6_900_000),
    },
    {
        number: 1043,
        customer: customers.ali,
        placed: { day: "yesterday", time: "17:40" },
        status: "completed",
        total: toman(565_000_000),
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
const REVENUE_MILLIONS = [
    1562.0, 1420.5, 1781.0, 1657.5, 1945.0, 2063.0, 1821.5, 1743.5, 1975.5, 2156.0, 2012.5, 2234.0, 2101.5, 2291.5,
];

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

/** Reviews waiting for moderation: the sidebar's «نقد و بررسی‌ها» chip. */
export const reviewsPending = 4;

/**
 * «سفارش‌ها بر اساس وضعیت», the 14-day mix (67 orders), largest first (the admin's slice order): the
 * hero's status donut, and the source chapter 2's `orderTabs` must agree with (the pending,
 * processing and completed counts), which the data test pins.
 */
export const statuses: readonly { key: OrderStatus; count: number }[] = [
    { key: "completed", count: 48 },
    { key: "processing", count: 11 },
    { key: "pending", count: 6 },
    { key: "cancelled", count: 2 },
];

export const statusTotal = statuses.reduce((sum, slice) => sum + slice.count, 0);

/**
 * The status card's three fulfilment lines under the donut: the average paid → completed time, the
 * cancellation rate against the previous window (the donut's 2 of 67, down from 4.5%), and the
 * orders waiting more than two days (the queue tile's pill).
 */
export const operations = {
    avgProcessingDays: 1.8,
    cancellationRate: (statuses.find((slice) => slice.key === "cancelled")?.count ?? 0) / statusTotal,
    previousCancellationRate: 0.045,
    overdue: kpis.awaitingShipment.overdue,
} as const;

/**
 * The previous 14 days of revenue (Toman, millions), «روند فروش»'s dashed line on the same day
 * offsets as this window's.
 */
const PREVIOUS_MILLIONS = [
    1405.5, 1350.0, 1520.5, 1488.0, 1610.0, 1702.5, 1590.5, 1555.0, 1688.5, 1790.0, 1702.0, 1860.5, 1795.0, 1920.5,
];

/**
 * «روند فروش» over the dashboard's 14-day window, ending today (1 to 14 Azar): this window is the
 * revenue tile's series, so its last day takes #1048 at S3 like the tile; the previous window is
 * dashed. Totals and the change are derived, never typed.
 */
export const salesTrend = {
    days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    month: "آذر",
    current: kpis.revenueToday.series,
    previous: PREVIOUS_MILLIONS.map(millions),
} as const;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The window's total before and after #1048, and its change against the previous window (percent). */
export const salesTotals = {
    before: sum(salesTrend.current.before),
    after: sum(salesTrend.current.after),
    previous: sum(salesTrend.previous),
} as const;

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
        total: toman(24_900_000),
        payment: { method: "zibal", state: "paid" },
    },
    {
        number: 1041,
        customer: customers.hossein,
        placed: { day: "yesterday", time: "12:09" },
        status: "completed",
        total: toman(34_400_000),
        payment: { method: "zarinpal", state: "paid" },
    },
];

/**
 * Order #1046 (نگار احمدی, شیراز), the one chapter 2 refunds: two pairs of wireless earbuds as gifts,
 * Tipax shipping on top. One pair arrived faulty, so the shop refunds one unit of that line through
 * ZarinPal. Its lines plus shipping equal the dashboard's total.
 */
export const order1046 = {
    number: 1046,
    lines: [{ product: products.earbuds, quantity: 2 }] satisfies OrderLine[],
    shippingTotal: toman(390_000),
    gateway: "zarinpal",
    /** The line and quantity the refund picks. */
    refund: { product: "earbuds", quantity: 1 },
} as const;

/** What the refund dialog sends back: one pair of earbuds, Rial. */
export const order1046Refund = products.earbuds.price * order1046.refund.quantity;

/** A shipping method's delivery mode (`Shipping.modes.*` in the admin). */
export type DeliveryMode = "carrier" | "scheduled";

export interface ShippingMethod {
    /** The provider-logo code (`@raayti/shared/provider-logos`); `own_courier` draws the truck tile. */
    logo: "tipax" | "chapar" | "own_courier";
    title: string;
    /** The method's machine code, as the admin's code column prints it (Latin, left to right). */
    code: string;
    mode: DeliveryMode;
    /** Transit range in working days (carrier methods only). */
    transit?: { min: number; max: number };
    /** Days to prepare an order before it leaves (carrier methods only). */
    handlingDays?: number;
    /** The dispatch cutoff, `HH:mm` (carrier methods only). */
    cutoff?: string;
    zones: number;
}

/**
 * Chapter 3's shipping methods (`shipping-methods-view.tsx`): two nationwide carriers with their
 * transit promise, and the shop's own courier in Tehran, where the customer books a day and a time
 * window. Carriers are live integrations with logos in the registry (analysis 08 §4); Iran Post is
 * left out until its logo is a vector (README "Heavy PNG logos").
 */
export const shippingMethods: readonly ShippingMethod[] = [
    {
        logo: "tipax",
        title: "تیپاکس",
        code: "tipax",
        mode: "carrier",
        transit: { min: 1, max: 3 },
        handlingDays: 1,
        cutoff: "14:00",
        zones: 2,
    },
    { logo: "chapar", title: "چاپار", code: "chapar", mode: "carrier", transit: { min: 2, max: 4 }, handlingDays: 1, zones: 1 },
    { logo: "own_courier", title: "پیک ولتا", code: "courier_tehran", mode: "scheduled", zones: 1 },
];

/** Why a day or window cannot be booked (`delivery.reasons.*` in the storefront). */
export type SlotReason = "closed" | "full";

export interface SlotDay {
    weekday: string;
    /** Day of the month in آذر. */
    day: number;
    /** The day's "from" price, Rial; absent when nothing can be booked. */
    price?: number;
    reason?: SlotReason;
}

/**
 * The checkout's day cards for the shop's courier, the five days after the demo's «today» (Tuesday
 * 14 Azar): Wednesday is fully booked, Friday is the weekly holiday the shipping calendar closes,
 * Thursday is the first open day (picked by default) and the customer moves to Saturday.
 */
export const slotDays: readonly SlotDay[] = [
    { weekday: "چهارشنبه", day: 15, reason: "full" },
    { weekday: "پنجشنبه", day: 16, price: toman(150_000) },
    { weekday: "جمعه", day: 17, reason: "closed" },
    { weekday: "شنبه", day: 18, price: toman(150_000) },
    { weekday: "یکشنبه", day: 19, price: toman(150_000) },
];

/** Index of the day the checkout opens on (the first bookable), and of the one the customer picks. */
export const slotDayDefault = 1;
export const slotDayPicked = 3;

export interface SlotWindow {
    /** Whole hours, 24-hour clock. */
    from: number;
    to: number;
    /** On the picked day: seats left when few, or why it cannot be booked. */
    remaining?: number;
    reason?: SlotReason;
}

/** The picked day's windows: the evening is full, the afternoon nearly so, and the customer takes the noon window. */
export const slotWindows: readonly SlotWindow[] = [
    { from: 9, to: 12 },
    { from: 12, to: 15 },
    { from: 15, to: 18, remaining: 2 },
    { from: 18, to: 21, reason: "full" },
];

/** Index of the window the customer books. */
export const slotWindowPicked = 1;

/** A delivery state in the messages log (`Messages.status.*`). */
export type MessageStatus = "queued" | "delivered";

export interface ShopMessage {
    time: string;
    type: "order_placed" | "order_shipped" | "product_back_in_stock";
    /** Masked, as the API sends it, in Persian digits (the log's rule); rendered left to right inside `<bdi>`. */
    recipient: string;
    status: MessageStatus;
}

/**
 * The messages log strip under chapter 3's shot, newest first: this morning's shipping SMS for
 * order #1048 (the hero's story ends with it), and an older one. `incomingMessage` lands on top when
 * the customer books her slot: the order confirmation, queued, then delivered.
 */
export const shopMessages: readonly ShopMessage[] = [
    { time: order1048.shipping.time, type: "order_shipped", recipient: "۰۹۱۲****۵۶۷", status: "delivered" },
    { time: "09:58", type: "order_shipped", recipient: "۰۹۱۷****۲۱۰", status: "delivered" },
];

export const incomingMessage: ShopMessage = {
    time: "11:06",
    type: "order_placed",
    recipient: "۰۹۳۵****۷۸۱",
    status: "queued",
};

/**
 * Chapter 4's orders map: every order «ولتا» has taken (all time, the 78 of chapter 2's «همه»
 * tab) by the customer's province, ISO 3166-2:IR code → orders and Toman revenue. Order #1048 from
 * Tehran is the last one in: the script adds it (Tehran ۲۱ → ۲۲, total ۷۷ → ۷۸). Fourteen
 * provinces have no order yet and stay grey; the spread gives the admin's quantile legend all five
 * bands.
 */
export const provinceOrders: Readonly<Record<string, { orders: number; revenue: number }>> = {
    "IR-24": { orders: 22, revenue: toman(1_588_800_000) },
    "IR-11": { orders: 9, revenue: toman(592_200_000) },
    "IR-08": { orders: 8, revenue: toman(549_000_000) },
    "IR-10": { orders: 5, revenue: toman(297_600_000) },
    "IR-31": { orders: 5, revenue: toman(312_600_000) },
    "IR-04": { orders: 4, revenue: toman(262_800_000) },
    "IR-03": { orders: 4, revenue: toman(235_200_000) },
    "IR-02": { orders: 3, revenue: toman(176_400_000) },
    "IR-07": { orders: 3, revenue: toman(195_600_000) },
    "IR-26": { orders: 3, revenue: toman(151_800_000) },
    "IR-22": { orders: 3, revenue: toman(204_600_000) },
    "IR-09": { orders: 2, revenue: toman(112_200_000) },
    "IR-14": { orders: 2, revenue: toman(118_800_000) },
    "IR-01": { orders: 2, revenue: toman(99_600_000) },
    "IR-05": { orders: 1, revenue: toman(67_200_000) },
    "IR-19": { orders: 1, revenue: toman(80_400_000) },
    "IR-28": { orders: 1, revenue: toman(63_000_000) },
};

/** Persian names of the provinces chapter 4 lists by name (the side list and the tooltip). */
export const provinceNames: Readonly<Record<string, string>> = {
    "IR-24": "تهران",
    "IR-11": "اصفهان",
    "IR-08": "فارس",
    "IR-10": "خراسان رضوی",
    "IR-31": "البرز",
    "IR-04": "آذربایجان شرقی",
};

/** The province order #1048 came from, and the order count it had before. */
export const mapIncoming = { code: "IR-24", ordersBefore: 21 } as const;

/** Distinct customers behind the 78 orders (the map's third KPI tile). */
export const mapCustomers = 61;

/**
 * The craft band's back-in-stock card: the smartwatch, out of stock, with customers waiting on it.
 * Saving a restock of 12 notifies them by SMS.
 */
export const restock = { product: products.watch, waiting: 7, added: 12 } as const;

/** The craft band's smart-date card: what the operator types, and the range the panel resolves it to (the Jalali week before «today»). */
export const smartDate = { typed: ["هفتهٔ", "پیش"], range: "۴ تا ۱۰ آذر" } as const;
