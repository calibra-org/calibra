import {
    Count,
    IsolatedText,
    num,
    Page,
    PageHeader,
    Primary,
    Slug,
    Thumb,
    Workbench,
    WorkbenchFooter,
    WorkbenchHeader,
} from "./kit";
import { TaxName, TaxTable } from "./taxonomy";

/**
 * «برندها» (`views/products/brands/brands-view.tsx`): the idle inspector, then the list card with
 * its tabs, search and the table: logo tile and name, slug, product count.
 */

const BRANDS = [
    ["اپل", "apple", 31],
    ["انکر", "anker", 22],
    ["ایسوس", "asus", 17],
    ["ال‌جی", "lg", 9],
    ["لاجیتک", "logitech", 14],
    ["لنوو", "lenovo", 12],
    ["سامسونگ", "samsung", 48],
    ["سونی", "sony", 11],
    ["شیائومی", "xiaomi", 39],
    ["کیکرون", "keychron", 0],
] as const;

export default function BrandsPage() {
    const attachments = BRANDS.reduce((sum, brand) => sum + brand[2], 0);
    const empty = BRANDS.filter((brand) => brand[2] === 0).length;
    return (
        <Page>
            <PageHeader
                title="برندها"
                help
                subtitle={`${num(BRANDS.length)} برند · ${num(attachments)} پیوند با محصولات · ${num(empty)} بدون محصول`}
            >
                <Primary>افزودن برند</Primary>
            </PageHeader>
            <Workbench idleIcon="ribbon" idle="یک برند را برای ویرایش انتخاب کنید، یا از بالای صفحه برند تازه بسازید.">
                <WorkbenchHeader
                    tabs={[
                        ["همه", BRANDS.length],
                        ["دارای محصول", BRANDS.length - empty],
                        ["بدون محصول", empty],
                    ]}
                    search="جست‌وجو بر اساس نام یا نامک"
                />
                <TaxTable
                    columns={[{ label: "نام", sort: true }, { label: "نامک" }, { label: "تعداد محصول", end: true, width: 120 }]}
                    rows={BRANDS.map(([name, slug, count]) => [
                        <span key="name" className="flex min-w-0 items-center gap-2.5">
                            <Thumb icon="image" size="size-7" />
                            <TaxName>
                                <IsolatedText text={name} />
                            </TaxName>
                        </span>,
                        <Slug key="slug" value={slug} />,
                        <Count key="count" value={count} />,
                    ])}
                />
                <WorkbenchFooter>نمایش هر {num(BRANDS.length)} برند</WorkbenchFooter>
            </Workbench>
        </Page>
    );
}
