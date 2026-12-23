/**
 * The storefront labels the DM card and the sign-up's shop preview print, copied from the storefront's own Persian catalogues
 * (`apps/web/messages/fa.json`, and `apps/web/messages/bazaar/fa/<file>.json` for keys written
 * `bazaar/<file>:<path>`), keyed by where they live. The landing ships no storefront catalogue, so
 * the strings are copied; `storefront-strings.test.ts` reads those files and fails when a key
 * disappears or its value changes, so a relabel in the shop never leaves a stale mock behind
 * (the hero's `admin-strings.ts` does the same for the admin).
 *
 * ICU arguments (`{place}`, `{formatted}`) stay as written; {@link storefrontString} fills them.
 */
export const STOREFRONT_STRINGS = {
    "product.inStock": "موجود در انبار",
    "product.addToCart": "افزودن به سبد",
    "product.added": "به سبد خرید اضافه شد",
    "delivery.pdpFree": "ارسال رایگان به {place}",
    "delivery.title": "زمان ارسال",
    "delivery.chooseWindow": "بازهٔ زمانی ارسال در {day}",
    "delivery.remaining": "فقط {count} ظرفیت",
    "delivery.reasons.closed": "تعطیل",
    "delivery.reasons.full": "ظرفیت تکمیل",
    "home.perkSecure": "پرداخت امن اینترنتی",
    "checkout.title": "تسویه حساب",
    "checkout.verify.title": "تأیید شمارهٔ موبایل",
    "checkout.verify.phoneLabel": "شمارهٔ موبایل",
    "checkout.verify.codeLabel": "کد تأیید",
    "cart.shipping": "هزینه ارسال",
    "cart.free": "رایگان",
    "result.retryWith": "پرداخت با",
    "paymentStatus.paid": "پرداخت‌شده",
    "result.viewOrder": "مشاهده سفارش",
    "bazaar/shell:searchPlaceholder": "جستجو در کالاها",
    "bazaar/shell:searchIn": "جستجو در",
    "bazaar/shell:categories": "دسته‌بندی کالاها",
    "bazaar/shell:deals": "پیشنهادهای ویژه",
    "bazaar/shell:signInOrUp": "ورود | ثبت‌نام",
    "bazaar/home:hero.catalogEmpty": "خرید آسان، ارسال سریع و پرداخت امن",
    "bazaar/home:hero.brandCta": "شروع خرید",
    "delivery.chooseAddress": "انتخاب آدرس",
    "delivery.chooseCityShort": "انتخاب شهر",
    "bazaar/home:shortcuts.deals": "تخفیف‌ها",
    "bazaar/home:shortcuts.bestSellers": "پرفروش‌ها",
    "bazaar/home:shortcuts.newest": "تازه‌ها",
    "bazaar/home:shortcuts.featured": "منتخب‌ها",
    "bazaar/home:shortcuts.categories": "دسته‌بندی‌ها",
    "bazaar/home:shortcuts.brands": "برندها",
    "bazaar/home:shortcuts.orders": "سفارش‌های من",
    "bazaar/home:shortcuts.lists": "لیست‌های من",
    "bazaar/home:promo.cta": "مشاهده",
    "bazaar/home:offers.cta": "مشاهده کالاها",
    "bazaar/home:shopByCategory": "خرید بر اساس دسته‌بندی",
    "bazaar/common:seeAll": "مشاهده همه",
    "bazaar/checkout:stepCart": "سبد خرید",
    "bazaar/checkout:stepDelivery": "آدرس و زمان ارسال",
    "bazaar/checkout:stepPayment": "پرداخت",
    "bazaar/checkout:payable": "مبلغ قابل پرداخت",
    "bazaar/checkout:gatewayHint": "پرداخت در صفحه امن بانک",
    "bazaar/checkout:result.total": "مبلغ کل",
    "bazaar/checkout:result.nextPaid": "فروشگاه سفارش شما را آماده می‌کند و هر مرحله را پیامک می‌کند.",
    "bazaar/cart:itemsPrice": "قیمت کالاها ({formatted})",
} as const;

export type StorefrontStringKey = keyof typeof STOREFRONT_STRINGS;

/** A storefront label, with its ICU `{name}` arguments filled from `values` (already formatted). */
export function storefrontString(key: StorefrontStringKey, values: Record<string, string> = {}): string {
    return STOREFRONT_STRINGS[key].replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
