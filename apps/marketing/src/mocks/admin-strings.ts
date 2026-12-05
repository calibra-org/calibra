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
    "Orders.list.title": "سفارش‌ها",
    "Orders.list.totalOrders": "{count} سفارش",
    "Orders.list.newOrder": "سفارش جدید",
    "Orders.list.export": "خروجی",
    "Orders.list.searchPlaceholder": "جست‌وجوی سفارش، مشتری، ایمیل یا کد رهگیری…",
    "Orders.list.tabs.all": "همه",
    "Orders.list.tabs.more": "وضعیت‌های دیگر",
    "Orders.list.columns.number": "سفارش",
    "Orders.list.columns.date": "تاریخ",
    "Orders.list.columns.status": "وضعیت",
    "Orders.list.columns.customer": "مشتری",
    "Orders.list.columns.total": "مبلغ",
    "Orders.list.columns.payment": "پرداخت",
    "Orders.list.payment.zarinpal": "زرین‌پال",
    "Orders.list.payment.zibal": "زیبال",
    "Orders.list.payment.cod": "پرداخت در محل",
    "OrderStatus.on_hold": "در انتظار تأیید",
    "PaymentStatus.short.awaiting_payment": "در انتظار پرداخت",
    "PaymentStatus.short.awaiting_collection": "در انتظار دریافت وجه",
    "Orders.record.refundDialog.title": "بازگشت وجه سفارش #{number}",
    "Orders.record.refundDialog.refundable": "قابل بازگشت: {amount}",
    "Orders.record.refundDialog.lines": "کالاهای برگشتی",
    "Orders.record.refundDialog.unitPrice": "هر عدد {amount}",
    "Orders.record.refundDialog.of": "از {count}",
    "Orders.record.refundDialog.restock": "بازگشت به موجودی",
    "Orders.record.refundDialog.restockHint": "تعداد انتخاب‌شده به موجودی انبار برمی‌گردد",
    "Orders.record.refundDialog.total": "مبلغ بازگشت",
    "Orders.record.refundDialog.destinationGateway": "از طریق {gateway}",
    "Orders.record.refundDialog.cancel": "انصراف",
    "Orders.record.refundDialog.nothing": "مبلغی انتخاب نشده",
    "Orders.record.refundDialog.submit": "بازگشت {amount}",
} as const;

export type AdminStringKey = keyof typeof ADMIN_STRINGS;

/** An admin label, with its ICU `{name}` arguments filled from `values` (already formatted). */
export function adminString(key: AdminStringKey, values: Record<string, string> = {}): string {
    return ADMIN_STRINGS[key].replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
