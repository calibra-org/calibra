import { Badge, Btn, Icon, Label, Page, PageHeader } from "./kit";

/**
 * «قالب فروشگاه» (`views/templates/templates-view.tsx`): the preview hint, then one card per
 * template, «بازار» (active, composable) first and «پایه» second, with the pitch and features the
 * API's catalogue gives them.
 */

const TEMPLATES = [
    {
        key: "bazaar",
        name: "بازار",
        current: true,
        chip: "قابل طراحی در ویرایشگر",
        pitch: "فروشگاهی پرجنب‌وجوش به سبک بازارهای آنلاین بزرگ، با صفحهٔ اول و صفحه‌هایی که خودتان می‌چینید.",
        features: [
            "طراحی صفحهٔ اول و صفحه‌ها در ویرایشگر دیداری",
            "منوی بزرگ دسته‌بندی‌ها با زیرشاخه‌ها",
            "نوار پیشنهادهای شگفت‌انگیز با شمارش معکوس",
            "صفحه‌های محتوایی مثل دربارهٔ ما و راهنمای خرید",
            "طراحی‌شده اول برای موبایل",
        ],
    },
    {
        key: "default",
        name: "پایه",
        current: false,
        chip: "چیدمان ثابت",
        pitch: "فروشگاهی ساده و سبک با چیدمان ثابت؛ همهٔ امکانات خرید، بدون شلوغی.",
        features: ["کاتالوگ، سبد خرید، پرداخت و حساب کاربری", "چیدمان ثابت و خلوت", "صفحه‌های سبک و سریع"],
    },
] as const;

export default function TemplatesPage() {
    return (
        <Page gap="gap-6">
            <PageHeader
                title="قالب فروشگاه"
                subtitle="ظاهر فروشگاه را با یک قالب آماده عوض کنید. محصولات، سفارش‌ها و مشتری‌ها دست نمی‌خورند."
            />
            <div className="flex max-w-[72rem] flex-col gap-4">
                <p className="flex items-start gap-2 text-meta text-muted-foreground">
                    <Icon name="info" className="mt-px size-3.5 shrink-0" />
                    پیش‌نمایش فقط برای خود شما باز می‌شود و بازدیدکنندگان همان قالب فعال را می‌بینند.
                </p>
                <ul className="grid grid-cols-2 gap-4">
                    {TEMPLATES.map((template) => (
                        <li
                            key={template.key}
                            className={`flex w-full flex-col overflow-hidden rounded-lg border bg-card ${template.current ? "border-selected-edge" : "border-border"}`}
                        >
                            <div className="relative aspect-[8/5] w-full overflow-hidden border-border-subtle border-b bg-inset">
                                {/* oxlint-disable-next-line nextjs/no-img-element -- the template's 960px sample, lazy inside a mock page chunk; next/image adds a loader for no gain */}
                                <img
                                    src={`/template-previews/${template.key}.webp`}
                                    alt=""
                                    width={960}
                                    height={600}
                                    loading="lazy"
                                    decoding="async"
                                    className="absolute inset-0 size-full object-cover object-top"
                                />
                            </div>
                            <div className="flex flex-1 flex-col gap-3 p-4">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-foreground-heading text-heading">{template.name}</span>
                                    {template.current && <Badge tone="success">فعال</Badge>}
                                    <Label>{template.chip}</Label>
                                </div>
                                <p className="text-body text-muted-foreground">{template.pitch}</p>
                                <ul className="flex flex-col gap-1.5 text-ui">
                                    {template.features.map((feature) => (
                                        <li key={feature} className="flex items-start gap-2">
                                            <Icon name="check" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                            {feature}
                                        </li>
                                    ))}
                                </ul>
                                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                                    {template.current ? (
                                        <>
                                            <Btn variant="secondary" icon="palette">
                                                طراحی فروشگاه
                                            </Btn>
                                            <Btn variant="ghost" icon="externalLink">
                                                مشاهده فروشگاه
                                            </Btn>
                                        </>
                                    ) : (
                                        <>
                                            <Btn variant="secondary">فعال‌سازی</Btn>
                                            <Btn variant="ghost" icon="eye">
                                                پیش‌نمایش
                                            </Btn>
                                        </>
                                    )}
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </Page>
    );
}
