import { Code, Icon, num, Page, PageHeader, Primary, Workbench, WorkbenchFooter, WorkbenchHeader } from "./kit";
import { TaxName, TaxTable } from "./taxonomy";

/**
 * «ویژگی‌های محصول» (`views/products/attributes/attributes-view.tsx`): the idle inspector, then the
 * list card with search only and the table: name, code, order, the folded options toggle, and the
 * row icons with the options shortcut first.
 */

const ATTRIBUTES = [
    ["پردازنده", "cpu", "نام"],
    ["حافظهٔ داخلی", "storage", "ترتیب دستی"],
    ["حافظهٔ رم", "ram", "ترتیب دستی"],
    ["رنگ", "color", "ترتیب دستی"],
    ["سایز صفحه‌نمایش", "screen-size", "ترتیب دستی"],
    ["شبکهٔ ارتباطی", "network", "نام"],
    ["ظرفیت باتری", "battery", "ترتیب دستی"],
    ["گارانتی", "warranty", "شناسه"],
] as const;

export default function AttributesPage() {
    return (
        <Page>
            <PageHeader title="ویژگی‌های محصول" help subtitle={`${num(ATTRIBUTES.length)} ویژگی`}>
                <Primary>افزودن ویژگی</Primary>
            </PageHeader>
            <Workbench idleIcon="sparkles" idle="یک ویژگی را برای ویرایش انتخاب کنید، یا از بالای صفحه ویژگی تازه بسازید.">
                <WorkbenchHeader search="جست‌وجو بر اساس نام یا نامک" />
                <TaxTable
                    icons={["sliders", "pencil", "trash"]}
                    columns={[
                        { label: "نام", sort: true },
                        { label: "کد", width: 130 },
                        { label: "ترتیب", width: 100 },
                        { label: "گزینه‌ها", width: 100 },
                    ]}
                    rows={ATTRIBUTES.map(([name, code, order]) => [
                        <TaxName key="name">{name}</TaxName>,
                        <Code key="code" value={code} strong={false} />,
                        <span key="order" className="text-meta text-muted-foreground">
                            {order}
                        </span>,
                        <span
                            key="terms"
                            className="inline-flex items-center gap-1 text-muted-foreground text-ui hover:text-foreground"
                        >
                            <Icon name="chevronEnd" className="size-3.5" />
                            گزینه‌ها
                        </span>,
                    ])}
                />
                <WorkbenchFooter>نمایش هر {num(ATTRIBUTES.length)} ویژگی</WorkbenchFooter>
            </Workbench>
        </Page>
    );
}
