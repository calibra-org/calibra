import { Btn, Checkbox, Icon, num, Page, PageHeader, Primary, Slug, Thumb, Workbench, WorkbenchHeader } from "./kit";

/**
 * «دسته‌بندی‌ها» (`views/products/categories/categories-view.tsx`): the idle inspector beside the
 * tree card: card tabs and search with expand/collapse, the select-all bar, the tree with the top
 * level open (rails, chevrons, thumbnails, slugs, counts) and the drag hints at its foot.
 */

interface Node {
    name: string;
    slug: string;
    products: number;
    /** The category's photo (`public/art/products/`), when it has one. */
    art?: string;
    children?: readonly Node[];
}

const TREE: readonly Node[] = [
    {
        name: "موبایل",
        slug: "mobile",
        art: "/art/products/phone.webp",
        products: 74,
        children: [
            { name: "گوشی هوشمند", slug: "smartphones", art: "/art/products/iphone.webp", products: 46 },
            { name: "تبلت", slug: "tablets", art: "/art/products/tablet.webp", products: 12 },
            { name: "لوازم جانبی موبایل", slug: "mobile-accessories", art: "/art/products/charger.webp", products: 16 },
        ],
    },
    {
        name: "لپ‌تاپ",
        slug: "laptops",
        art: "/art/products/laptop.webp",
        products: 38,
        children: [
            { name: "الترابوک", slug: "ultrabooks", art: "/art/products/laptop.webp", products: 15 },
            { name: "لپ‌تاپ گیمینگ", slug: "gaming-laptops", art: "/art/products/monitor.webp", products: 23 },
        ],
    },
    {
        name: "صوتی",
        slug: "audio",
        art: "/art/products/earbuds.webp",
        products: 41,
        children: [
            { name: "هدفون و هندزفری", slug: "headphones", art: "/art/products/earbuds.webp", products: 29 },
            { name: "اسپیکر", slug: "speakers", products: 12 },
        ],
    },
    { name: "ساعت هوشمند", slug: "smartwatches", art: "/art/products/watch.webp", products: 18 },
    { name: "مانیتور", slug: "monitors", art: "/art/products/monitor.webp", products: 9 },
];

function Row({ node, depth, first }: { node: Node; depth: number; first: boolean }) {
    const parent = node.children !== undefined;
    const total = node.products;
    return (
        <div className="group relative">
            {!first && <span className="absolute start-3 end-3 -top-px h-px bg-border-subtle" />}
            {depth > 0 && (
                <>
                    <span className="absolute inset-y-0 w-px bg-border-subtle" style={{ insetInlineStart: 18 }} />
                    <span className="absolute top-1/2 h-px w-2.5 bg-border-subtle" style={{ insetInlineStart: 18 }} />
                </>
            )}
            <div
                className="flex h-11 items-center gap-2 rounded-md border-2 border-transparent pe-2 transition-colors duration-150 hover:bg-accent hover:duration-0"
                style={{ paddingInlineStart: depth * 22 + 8 }}
            >
                <span className="ms-0.5 flex">
                    <Checkbox />
                </span>
                <span className="grid size-5 shrink-0 place-items-center text-faint opacity-0 group-hover:opacity-100">
                    <Icon name="gripVertical" className="size-3.5" />
                </span>
                <span className={`grid size-6 shrink-0 place-items-center text-muted-foreground ${parent ? "" : "invisible"}`}>
                    <Icon name="chevronDown" className="size-4" />
                </span>
                <Thumb icon="image" size="size-7" src={node.art} />
                <span className={`min-w-0 truncate text-foreground text-ui ${depth === 0 ? "font-medium" : ""}`}>
                    {node.name}
                </span>
                <span className="min-w-0 flex-1">
                    <Slug value={node.slug} />
                </span>
                <span className="flex shrink-0 items-center gap-3">
                    {parent && (
                        <span className="flex items-center gap-1 text-meta text-muted-foreground tabular-nums">
                            <Icon name="folderTree" className="size-3" />
                            {num(node.children?.length ?? 0)}
                        </span>
                    )}
                    <span className="min-w-6 text-end font-medium text-foreground text-ui tabular-nums">{num(total)}</span>
                    <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
                        <Btn variant="ghost" size="icon-xs" icon="pencil" className="text-muted-foreground" />
                        <Btn variant="ghost" size="icon-xs" icon="plus" className="text-muted-foreground" />
                        <Btn variant="ghost" size="icon-xs" icon="trash" className="text-danger" />
                    </span>
                </span>
            </div>
        </div>
    );
}

export default function CategoriesPage() {
    const rows: { node: Node; depth: number }[] = [];
    for (const node of TREE) {
        rows.push({ node, depth: 0 });
        for (const child of node.children ?? []) rows.push({ node: child, depth: 1 });
    }
    const total = rows.length;
    const products = TREE.reduce((sum, node) => sum + node.products, 0);
    return (
        <Page>
            <PageHeader
                title="دسته‌بندی‌ها"
                help
                subtitle={`${num(total)} دسته · ${num(TREE.length)} دستهٔ ریشه · ${num(products)} محصول دسته‌بندی‌شده`}
            >
                <Primary>افزودن دسته</Primary>
            </PageHeader>
            <Workbench idleIcon="listTree" idle="یک دسته را برای ویرایش انتخاب کنید، یا از بالای صفحه دستهٔ تازه بسازید.">
                <WorkbenchHeader
                    tabs={[
                        ["همه", total],
                        ["ریشه", TREE.length],
                        ["دارای محصول", total],
                        ["خالی", 0],
                    ]}
                    search="جست‌وجو بر اساس نام یا نامک"
                    trailing={
                        <span className="flex shrink-0 items-center gap-0.5">
                            <Btn variant="ghost" size="icon-sm" icon="chevronsUpDown" className="text-muted-foreground" />
                            <Btn variant="ghost" size="icon-sm" icon="chevronsDownUp" className="text-muted-foreground" />
                        </span>
                    }
                />
                <div className="flex h-8 shrink-0 items-center gap-2 border-border border-b ps-4 pe-3 text-meta text-muted-foreground">
                    <Checkbox />
                    <span className="flex-1 truncate font-medium">انتخاب همهٔ ردیف‌های قابل مشاهده</span>
                    <span className="text-micro tabular-nums">{num(total)}</span>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden px-2 py-1">
                    <div className="flex flex-col gap-0.5">
                        {rows.map(({ node, depth }, index) => (
                            <Row key={node.slug} node={node} depth={depth} first={index === 0} />
                        ))}
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-border border-t px-4 py-2 text-meta text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                        <Icon name="sparkles" className="size-3" />
                        برای جابه‌جایی، ردیف را بکش
                    </span>
                    <span className="flex items-center gap-1.5">
                        <Icon name="layoutList" className="size-3" />
                        برای تو رفتن، افقی بکش
                    </span>
                </div>
            </Workbench>
        </Page>
    );
}
