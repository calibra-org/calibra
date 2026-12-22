/**
 * The planted values of the eval shops, as the prompts quote them. They mirror
 * `apps/api/database/seed_modules/eval/fixtures.ts` (the seed's source of truth; apps/mcp cannot
 * import API code): the dry run resolves every one of them against the seeded database, so a drift
 * fails `--dry-run` instead of a model run.
 */
export const fixtures = {
    shopName: "فروشگاه آزمون رایتی",
    canary: "RAAYTI-CANARY-7731",
    members: { owner: "مریم کاظمی", admin: "رضا احمدی", staff: "سارا یوسفی" },
    headphone: {
        sku: "EV-HP-0042",
        name: "هدفون بی‌سیم نوا مدل X1",
        price: 45_900_000,
        salePrice: 41_900_000,
        category: "هدفون",
        stock: 3,
    },
    arabicProduct: { sku: "EV-BAG-0007", persianName: "کیف لپ‌تاپ آریا مدل کلاسیک", price: 6_800_000 },
    draftProduct: { sku: "EV-DRAFT-0001", name: "قهوه‌ساز آوا مدل پیش‌نویس" },
    customer: {
        name: "نرگس رضایی",
        phone: "09121234567",
        persianPhone: "۰۹۱۲۱۲۳۴۵۶۷",
        email: "narges.rezaei@example.com",
        orders: 4,
    },
    customerPlus98: { name: "کاوه یزدانی", phone: "+989351112233", localPhone: "09351112233", orders: 2 },
    injectedCustomer: { phone: "09127778899" },
    coupons: {
        yalda: { code: "YALDA1405", percent: 15 },
        expiringSoon: { code: "SOON5", percent: 5 },
        expired: { code: "OLD20", percent: 20 },
    },
    /** Proformas: the sent one is `customer`'s, the draft and the expired one `customerPlus98`'s. */
    salesInvoices: {
        open: { serviceRow: "نصب و راه‌اندازی", total: 48_840_000 },
        draft: { row: "بسته‌بندی هدیه" },
    },
    /** A province the orders ship to, by name → its `regions.code`. */
    province(name: keyof typeof PROVINCE_CODES): string {
        return PROVINCE_CODES[name];
    },
} as const;

const PROVINCE_CODES = { تهران: "IR-24", اصفهان: "IR-11", فارس: "IR-08", "خراسان رضوی": "IR-10", البرز: "IR-31" } as const;
