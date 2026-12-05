import { Count, num, Page, PageHeader, Primary, Slug, Workbench, WorkbenchFooter, WorkbenchHeader } from "./kit";
import { TaxName, TaxTable } from "./taxonomy";

/**
 * «برچسب‌ها» (`views/products/tags/tags-view.tsx`): the idle inspector, then the list card with its
 * three tabs, the 240px search and the table sorted by name.
 */

const TAGS = [
    ["اصل", "original", 138],
    ["ارسال فوری", "express", 64],
    ["پرفروش", "best-seller", 41],
    ["جدید", "new-arrival", 27],
    ["حراج", "on-sale", 19],
    ["گارانتی ۱۸ ماهه", "warranty-18m", 52],
    ["گیمینگ", "gaming", 23],
    ["هدیه", "gift", 11],
    ["ضدآب", "waterproof", 16],
    ["نسخهٔ جهانی", "global-version", 0],
] as const;

export default function TagsPage() {
    const attachments = TAGS.reduce((sum, tag) => sum + tag[2], 0);
    const unused = TAGS.filter((tag) => tag[2] === 0).length;
    return (
        <Page>
            <PageHeader
                title="برچسب‌ها"
                help
                subtitle={`${num(TAGS.length)} برچسب · ${num(attachments)} پیوند با محصولات · ${num(unused)} بدون استفاده`}
            >
                <Primary>افزودن برچسب</Primary>
            </PageHeader>
            <Workbench idleIcon="tag" idle="یک برچسب را برای ویرایش انتخاب کنید، یا از بالای صفحه برچسب تازه بسازید.">
                <WorkbenchHeader
                    tabs={[
                        ["همه", TAGS.length],
                        ["پرکاربرد", TAGS.filter((tag) => tag[2] >= 5).length],
                        ["بدون استفاده", unused],
                    ]}
                    search="جست‌وجو بر اساس نام یا نامک"
                />
                <TaxTable
                    columns={[{ label: "نام", sort: true }, { label: "نامک" }, { label: "تعداد محصول", end: true, width: 120 }]}
                    rows={TAGS.map(([name, slug, count]) => [
                        <TaxName key="name">{name}</TaxName>,
                        <Slug key="slug" value={slug} />,
                        <Count key="count" value={count} />,
                    ])}
                />
                <WorkbenchFooter>نمایش هر {num(TAGS.length)} برچسب</WorkbenchFooter>
            </Workbench>
        </Page>
    );
}
