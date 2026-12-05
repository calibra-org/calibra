import type { PageGlyph } from "#/icons/page-glyphs";

import { Count, Entity, Icon, Page, PageHeader, Primary, Slug, Switch, Thumb } from "./kit";
import { FallbackCard, LiteTable } from "./lite-table";

/**
 * «مجموعه‌ها» (`views/marketing/collections/collections-view.tsx`): «مجموعهٔ تازه», the auto-fill
 * card, then the collections in home-page order: title over its public path, type, count, the
 * public switch and the home-page mark.
 */

const TYPE: Record<"rule" | "manual", { icon: PageGlyph; circle: string; label: string }> = {
    rule: { icon: "wand", circle: "bg-info-subtle text-info", label: "خودکار" },
    manual: { icon: "listOrdered", circle: "bg-muted text-muted-foreground", label: "دست‌چین" },
};

const COLLECTIONS = [
    { title: "پرفروش‌های هفته", slug: "best-sellers", type: "rule", count: 24, public: true, home: true },
    { title: "گوشی‌های زیر ۲۰ میلیون", slug: "phones-under-20m", type: "rule", count: 18, public: true, home: true },
    { title: "هدیهٔ یلدا", slug: "yalda-gifts", type: "manual", count: 12, public: true, home: true },
    { title: "لوازم جانبی ضروری", slug: "essentials", type: "manual", count: 16, public: true, home: false },
    { title: "لپ‌تاپ دانشجویی", slug: "student-laptops", type: "rule", count: 9, public: true, home: false },
    { title: "گیمینگ", slug: "gaming", type: "manual", count: 7, public: false, home: false },
] as const;

export default function CollectionsPage() {
    const rows = COLLECTIONS.map((collection) => {
        const type = TYPE[collection.type];
        return [
            <Entity
                key="title"
                media={<Thumb icon="layoutGrid" />}
                name={collection.title}
                bottom={<Slug value={`/collections/${collection.slug}`} />}
            />,
            <span key="type" className="flex items-center gap-2 text-ui">
                <span className={`grid size-5 shrink-0 place-items-center rounded-full ${type.circle}`}>
                    <Icon name={type.icon} className="size-3" />
                </span>
                {type.label}
            </span>,
            <Count key="count" value={collection.count} />,
            <Switch key="public" on={collection.public} />,
            collection.home ? <Icon key="home" name="check" className="size-4 text-foreground" /> : null,
        ];
    });
    return (
        <Page>
            <PageHeader
                title="مجموعه‌ها"
                subtitle="مجموعه‌های دست‌چین یا خودکار از کالاها با صفحهٔ عمومی؛ بنرها و پیوندها می‌توانند به آن‌ها اشاره کنند. ترتیب ردیف‌ها ترتیب نوارهای صفحهٔ اصلی است."
            >
                <Primary>مجموعهٔ تازه</Primary>
            </PageHeader>
            <FallbackCard
                label="نمایش خودکار کالاهای منتخب"
                hint="وقتی هیچ مجموعه‌ای برای صفحهٔ اصلی فعال نیست، نوار «منتخب فروشگاه» به‌صورت خودکار نمایش داده می‌شود."
            />
            <LiteTable
                columns={[
                    { label: "عنوان" },
                    { label: "نوع" },
                    { label: "تعداد کالا", end: true },
                    { label: "عمومی" },
                    { label: "صفحهٔ اصلی" },
                ]}
                rows={rows}
            />
        </Page>
    );
}
