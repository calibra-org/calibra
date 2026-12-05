import type { ReactNode } from "react";

import { catalog, type CatalogItem, type ProductStatus } from "./data";
import {
    Badge,
    Btn,
    CountTabs,
    DateCell,
    GridCard,
    Icon,
    IsolatedText,
    MoneyCell,
    num,
    Page,
    PageHeader,
    Pager,
    Primary,
    Table,
    type Tone,
    Toolbar,
} from "./kit";

/**
 * «محصولات» (`views/products/list/products-list.tsx`): «بیشتر» and «افزودن محصول جدید», the status
 * tabs, the toolbar (no date chips), then the grid: the favourite star, the product with its SKU
 * (the quick links take the SKU's place under the pointer), price, stock, created, and status over
 * its last edit.
 */

const STATUS: Record<ProductStatus, { tone: Tone; label: string }> = {
    publish: { tone: "success", label: "منتشرشده" },
    draft: { tone: "neutral", label: "پیش‌نویس" },
    pending: { tone: "warning", label: "در انتظار" },
};

function Stock({ stock }: { stock: number }): ReactNode {
    if (stock === 0)
        return (
            <Badge tone="danger" dot={false}>
                ناموجود
            </Badge>
        );
    if (stock <= 3)
        return (
            <Badge tone="warning" dot={false}>
                {num(stock)} موجودی کم
            </Badge>
        );
    return (
        <span className="text-ui tabular-nums">
            <span className="font-medium text-foreground">{num(stock)}</span>
            <span className="ms-1 text-muted-foreground">موجود</span>
        </span>
    );
}

const QUICK = ["ویرایش", "ویرایش سریع", "نمایش", "کپی SKU"];

function ProductCell({ item }: { item: CatalogItem }) {
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-inset ring-1 ring-border-subtle">
                <Icon name="package" className="size-3.5 text-faint" />
            </span>
            <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground text-ui">
                    <IsolatedText text={item.name} />
                </span>
                <span className="grid text-meta">
                    <bdi
                        dir="ltr"
                        className="col-start-1 row-start-1 block truncate text-start text-muted-foreground group-hover/row:invisible"
                    >
                        {item.sku}
                    </bdi>
                    <span className="invisible col-start-1 row-start-1 flex items-center gap-1.5 truncate text-link group-hover/row:visible">
                        {QUICK.map((label, index) => (
                            <span key={label} className="flex items-center gap-1.5">
                                {index > 0 && <span className="size-1 rounded-full bg-border-strong" />}
                                <IsolatedText text={label} />
                            </span>
                        ))}
                    </span>
                </span>
            </span>
        </span>
    );
}

export default function ProductsPage() {
    const rows = catalog.map((item) => [
        <span key="fav" className="grid size-7 place-items-center rounded-full hover:bg-accent">
            <Icon name="star" className={item.favorite === true ? "size-4 fill-star text-star" : "size-4 text-faint"} />
        </span>,
        <ProductCell key="name" item={item} />,
        <MoneyCell key="price" value={item.price} compareAt={item.compareAt} />,
        <Stock key="stock" stock={item.stock} />,
        <DateCell key="created" day={item.created} />,
        <span key="status" className="flex flex-col items-start gap-0.5">
            <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
            <span className="text-meta text-muted-foreground">{item.updated}</span>
        </span>,
    ]);
    return (
        <Page>
            <PageHeader title="محصولات" subtitle={`${num(246)} محصول`}>
                <Btn trailing="chevronDown">بیشتر</Btn>
                <Primary>افزودن محصول جدید</Primary>
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", 246],
                    ["منتشرشده", 221],
                    ["پیش‌نویس", 17],
                    ["در انتظار", 8],
                    ["زباله‌دان", 3],
                ]}
            />
            <Toolbar search="جست‌وجوی محصول، SKU یا برچسب…" />
            <GridCard pager={<Pager size={20} total={246} />}>
                <Table
                    select
                    more
                    columns={[
                        { width: 48, className: "!px-1" },
                        { label: "محصول" },
                        { label: "قیمت", width: 170 },
                        { label: "موجودی", width: 130 },
                        { label: "تاریخ ایجاد", width: 120, sort: "down" },
                        { label: "وضعیت / تاریخ", width: 150 },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
