/**
 * The admin labels the product mocks print, copied from `apps/admin/messages/fa.json` and keyed by
 * their path in that catalogue (PLAN §4 P2.3). The landing ships no admin catalogue, so the strings
 * are copied; `admin-strings.test.ts` reads the admin's JSON and fails when a key disappears or its
 * value changes, so a relabel in the product never leaves a stale mock behind.
 *
 * ICU arguments (`{count}`, `{days}`) stay as written; {@link adminString} fills them.
 */
export const ADMIN_STRINGS = {
    "Nav.dashboard": "داشبورد",
    "Nav.analytics": "تحلیل و گزارش",
    "Nav.sales": "فروش",
    "Nav.orders": "سفارش‌ها",
    "Nav.returns": "مرجوعی‌ها",
    "Nav.customers": "مشتری‌ها",
    "Nav.catalog": "کاتالوگ",
    "Nav.marketing": "بازاریابی",
    "Nav.onlineStore": "فروشگاه آنلاین",
    "Nav.settings": "تنظیمات",

    "Command.trigger": "جست‌وجو یا رفتن به…",
    "Topbar.viewShop": "مشاهده فروشگاه",
    "Composer.customize": "ویرایش ظاهر فروشگاه",

    "Dashboard.title": "داشبورد",
    "Dashboard.subtitle": "نمای کلی فروشگاه در یک نگاه · امروز، {date}",
    "Dashboard.addProduct": "افزودن محصول",
    "Dashboard.rangeOption": "{days} روز اخیر",
    "Dashboard.rangeShort": "{days} روز",
    "Dashboard.scale.million": "میلیون {symbol}",
    "Dashboard.kpi.ordersToday": "سفارش‌های امروز",
    "Dashboard.kpi.revenueToday": "درآمد امروز",
    "Dashboard.kpi.awaitingShipment": "در انتظار ارسال",
    "Dashboard.kpi.newCustomers": "مشتریان جدید",
    "Dashboard.kpi.vsYesterday": "نسبت به دیروز",
    "Dashboard.kpi.vsLastWeek": "نسبت به هفتهٔ قبل",
    "Dashboard.kpi.overdue": "{count} سفارش بیش از ۲ روز",
    "Dashboard.sales.title": "روند فروش",
    "Dashboard.sales.vsPrevious": "نسبت به {days} روز قبل",
    "Dashboard.sales.thisPeriod": "این دوره",
    "Dashboard.sales.previousPeriod": "دورهٔ قبل",
    "Dashboard.statuses.title": "سفارش‌ها بر اساس وضعیت",
    "Dashboard.statuses.subtitle": "ترکیب وضعیت سفارش‌های {days} روز اخیر",
    "Dashboard.statuses.caption": "سفارش",
    "Dashboard.recentOrders.title": "سفارش‌های اخیر",
    "Dashboard.recentOrders.subtitle": "{count} سفارش آخر فروشگاه",
    "Dashboard.recentOrders.viewAll": "مشاهدهٔ همه",
    "Dashboard.recentOrders.today": "امروز، {time}",
    "Dashboard.recentOrders.yesterday": "دیروز، {time}",
    "Dashboard.recentOrders.columns.order": "سفارش",
    "Dashboard.recentOrders.columns.customer": "مشتری",
    "Dashboard.recentOrders.columns.time": "زمان",
    "Dashboard.recentOrders.columns.status": "وضعیت",
    "Dashboard.recentOrders.columns.total": "مبلغ",
    "Dashboard.topProducts.title": "پرفروش‌ترین محصولات",
    "Dashboard.topProducts.subtitle": "بر اساس تعداد فروش در {days} روز اخیر",
    "Dashboard.topProducts.units": "{count} فروش",
    "Dashboard.topProducts.lowStock": "موجودی {count} محصول پرفروش رو به اتمام است.",
    "Dashboard.topProducts.checkStock": "بررسی موجودی",

    "OrderStatus.pending": "در انتظار پرداخت",
    "OrderStatus.processing": "در حال پردازش",
    "OrderStatus.completed": "تکمیل‌شده",
    "OrderStatus.cancelled": "لغوشده",
    "PaymentStatus.short.paid": "پرداخت‌شده",

    "Orders.list.preview.sections.items": "اقلام",
    "Orders.list.preview.sections.payment": "پرداخت",
    "Orders.list.preview.sections.shipping": "ارسال",
    "Orders.list.preview.sections.timeline": "تاریخچهٔ وضعیت",
    "Orders.list.preview.qtyTimes": "{qty} × {price}",
    "Orders.list.preview.payment.method": "روش پرداخت",
    "Orders.list.preview.shipping.method": "روش ارسال",
    "Orders.list.preview.shipping.tracking": "کد رهگیری",
    "Orders.list.preview.shipping.notShipped": "هنوز ارسال نشده",
    "Orders.list.preview.actions.markShipped": "ثبت ارسال",
} as const;

export type AdminStringKey = keyof typeof ADMIN_STRINGS;

/** An admin label, with its ICU `{name}` arguments filled from `values` (already formatted). */
export function adminString(key: AdminStringKey, values: Record<string, string> = {}): string {
    return ADMIN_STRINGS[key].replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
