import type { PageGlyph } from "#/icons/page-glyphs";

import { Btn, Card, Field, Icon, Page, PageHeader, SettingRow } from "./kit";

/**
 * «تنظیمات» → «عمومی» (`views/settings/general/general-settings.tsx` in the store-config shell): the
 * 13rem settings rail, then the sticky header with «ذخیره» (disabled until something changes, so it
 * wears the outline look) and the four cards: address, general options, tax and coupons, currency.
 */

const RAIL: readonly (readonly [PageGlyph, string])[] = [
    ["sliders", "عمومی"],
    ["calendar", "تاریخ و زمان"],
    ["image", "رسانه"],
    ["package", "محصولات"],
    ["wallet", "مالیات"],
    ["truck", "ارسال"],
    ["banknote", "روش‌های پرداخت"],
    ["shoppingBag", "تسویه‌حساب"],
    ["sparkles", "پیشنهادها"],
    ["bell", "اطلاع‌رسانی‌ها"],
    ["inbox", "پیام‌های ارسالی"],
    ["rotateCcw", "مرجوعی"],
];

export default function SettingsPage() {
    return (
        <Page>
            <div className="grid min-h-0 grid-cols-[13rem_minmax(0,1fr)] gap-8">
                <nav className="flex flex-col gap-0.5 text-ui">
                    {RAIL.map(([icon, label], index) => (
                        <span
                            key={label}
                            className={`flex h-7 items-center gap-2 whitespace-nowrap rounded-md px-2 font-medium transition-colors duration-150 hover:duration-0 ${
                                index === 0
                                    ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs"
                                    : "text-muted-foreground hover:bg-accent"
                            }`}
                        >
                            <Icon
                                name={icon}
                                className={`size-4 stroke-[1.75] ${index === 0 ? "text-selected-foreground" : "text-faint"}`}
                            />
                            {label}
                        </span>
                    ))}
                </nav>
                <div className="flex min-w-0 flex-col gap-5">
                    <PageHeader title="عمومی" subtitle="نشانی فروشگاه، مناطق فروش و ارسال، مالیات و واحد پول.">
                        <Btn variant="disabled">ذخیره</Btn>
                    </PageHeader>
                    <div className="flex flex-col gap-6">
                        <Card title="آدرس فروشگاه" description="این نشانی برای محاسبهٔ نرخ مالیات و حمل و نقل استفاده می‌شود.">
                            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                                <Field
                                    className="col-span-2"
                                    label="آدرس ۱"
                                    value="تهران، خیابان ولیعصر، بالاتر از پارک ساعی، پلاک ۱۲۴۰"
                                />
                                <Field className="col-span-2" label="آدرس ۲" value="طبقهٔ دوم، واحد ۴" />
                                <Field label="کشور" value="ایران" select />
                                <Field label="استان" value="تهران" select />
                                <Field label="شهر" value="تهران" />
                                <Field label="کدپستی" value="۱۵۹۶۷۳۴۵۱۱" ltr />
                            </div>
                        </Card>
                        <Card title="گزینه‌های عمومی">
                            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                                <Field label="مکان‌های فروش" value="فروش به همه کشورها" select />
                                <Field label="مکان‌های حمل و نقل" value="حمل و نقل به همهٔ کشورهای فروش" select />
                                <Field label="مکان پیش‌فرض مشتری" value="آدرس پایهٔ فروشگاه" select />
                            </div>
                        </Card>
                        <Card title="مالیات و کوپن‌ها">
                            <div className="flex flex-col divide-y divide-border-subtle">
                                <SettingRow
                                    label="فعال کردن مالیات و محاسبهٔ آن"
                                    hint="نرخ‌ها قابل تنظیم خواهد بود و مالیات در زمان پرداخت محاسبه می‌شود."
                                    on={false}
                                />
                                <SettingRow
                                    label="فعال‌سازی استفاده از کدهای کوپن و تخفیف"
                                    hint="کوپن‌ها فقط از طریق سبد خرید و برگهٔ تسویه‌حساب قابل اعمال هستند."
                                />
                                <SettingRow
                                    label="محاسبهٔ پیاپی تخفیف چند کوپن"
                                    hint="زمانی که چند کوپن اعمال می‌شود، هر تخفیف روی قیمت کاهش‌یافتهٔ قبلی محاسبه می‌شود."
                                    on={false}
                                />
                            </div>
                        </Card>
                        <Card title="پیکربندی واحد پول" description="پیکربندی زیر، چگونگی نمایش قیمت در سایت را نشان می‌دهد.">
                            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                                <Field label="واحد پول" value="تومان (IRT)" select />
                                <Field label="جایگاه نماد پول" value="بعد از مبلغ (با فاصله)" select />
                            </div>
                            <div className="grid grid-cols-4 items-end gap-x-6 gap-y-5">
                                <Field label="جداکنندهٔ هزارگان" value="٬" ltr />
                                <Field label="جداکنندهٔ اعشاری" value="٫" ltr />
                                <Field label="تعداد اعشار" value="۰" ltr />
                                <div className="flex flex-col gap-1.5">
                                    <span className="text-foreground text-ui">پیش‌نمایش</span>
                                    <span className="flex h-9 items-center rounded-md border border-border border-dashed bg-inset px-3 font-medium text-ui tabular-nums">
                                        ۱۲۵٬۰۰۰ تومان
                                    </span>
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>
            </div>
        </Page>
    );
}
