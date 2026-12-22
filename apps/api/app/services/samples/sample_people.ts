import { OrderStatus } from "#enums/order_status";

/**
 * The sample customers. No phone and no email on purpose: a signed-in shopper adopts a guest customer
 * by phone (`guestCustomerForPhone`), and nothing may ever be sent to an invented number.
 */
export interface SamplePerson {
    firstName: string;
    lastName: string;
    /** Province name as `region_translations` has it (fa). */
    province: string;
    city: string;
    address: string;
    plaque: string;
    unit: string | null;
}

export const SAMPLE_PEOPLE: readonly SamplePerson[] = [
    {
        firstName: "مریم",
        lastName: "کریمی",
        province: "تهران",
        city: "تهران",
        address: "خیابان ستارخان، کوچهٔ نسترن",
        plaque: "۱۲",
        unit: "۳",
    },
    {
        firstName: "علی",
        lastName: "رضایی",
        province: "اصفهان",
        city: "اصفهان",
        address: "خیابان چهارباغ بالا، کوچهٔ بهار",
        plaque: "۴۵",
        unit: null,
    },
    {
        firstName: "زهرا",
        lastName: "احمدی",
        province: "فارس",
        city: "شیراز",
        address: "بلوار معالی‌آباد، کوچهٔ یاس",
        plaque: "۸",
        unit: "۲",
    },
    {
        firstName: "حسین",
        lastName: "موسوی",
        province: "خراسان رضوی",
        city: "مشهد",
        address: "بلوار سجاد، خیابان بهارستان",
        plaque: "۲۷",
        unit: "۵",
    },
];

/** One sample order: who, what (`[index in the pack's products, quantity]`), how long ago, and where it stands. */
export interface SampleOrderPlan {
    person: number;
    lines: ReadonlyArray<readonly [product: number, quantity: number]>;
    hoursAgo: number;
    status: OrderStatus.Processing | OrderStatus.Completed | OrderStatus.Cancelled;
    payment: "cod" | "bank_transfer";
}

/**
 * Seven orders over the last twelve days, oldest first: they get order numbers 1 to 7. The two that
 * wait to be sent are fresh, so no "late to ship" warning greets a new owner.
 */
export const SAMPLE_ORDERS: readonly SampleOrderPlan[] = [
    { person: 0, lines: [[1, 1]], hoursAgo: 282, status: OrderStatus.Completed, payment: "cod" },
    {
        person: 1,
        lines: [
            [5, 1],
            [7, 1],
        ],
        hoursAgo: 223,
        status: OrderStatus.Completed,
        payment: "bank_transfer",
    },
    { person: 2, lines: [[3, 1]], hoursAgo: 171, status: OrderStatus.Cancelled, payment: "bank_transfer" },
    { person: 0, lines: [[6, 1]], hoursAgo: 121, status: OrderStatus.Completed, payment: "cod" },
    {
        person: 3,
        lines: [
            [2, 1],
            [5, 1],
        ],
        hoursAgo: 76,
        status: OrderStatus.Completed,
        payment: "bank_transfer",
    },
    { person: 2, lines: [[7, 2]], hoursAgo: 27, status: OrderStatus.Processing, payment: "cod" },
    {
        person: 1,
        lines: [
            [1, 1],
            [6, 1],
        ],
        hoursAgo: 2,
        status: OrderStatus.Processing,
        payment: "cod",
    },
];

/** Registered post, in Rial. */
export const SAMPLE_SHIPPING_COST = 950_000;
