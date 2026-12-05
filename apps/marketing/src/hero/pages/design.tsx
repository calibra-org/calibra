import type { ReactNode } from "react";

import type { PageGlyph } from "#/icons/page-glyphs";
import { shop } from "#/mocks/demo-shop";

import { Badge, Btn, Card, Icon, Label, num, Page, PageHeader, Primary } from "./kit";

/**
 * «طراحی فروشگاه» (`views/settings/design/design-view.tsx`): the preview card (the template's sample
 * screenshot in a browser frame with the shop's own address), the page tiles, the template and
 * related cards, and the status and versions column. A document page: it clips at the frame's foot.
 */

const BRAND = "bg-mk-preset-teal-market";

function ShopMark({ big = false }: { big?: boolean }) {
    return (
        <span
            className={`grid shrink-0 place-items-center font-semibold text-on-swatch ${BRAND} ${big ? "size-10 rounded-md text-heading" : "size-4 rounded-[3px] text-[9px]"}`}
        >
            {shop.name.charAt(0)}
        </span>
    );
}

function PreviewCard() {
    return (
        <section className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="bg-inset p-3">
                <figure className="mx-auto max-w-[56rem] overflow-hidden rounded-md border border-border bg-card">
                    <div className="flex h-9 items-center gap-2 border-border-subtle border-b px-3">
                        <ShopMark />
                        <span className="truncate font-medium text-meta">{shop.name}</span>
                        <span className="ms-auto flex h-6 max-w-[60%] items-center gap-1.5 rounded-full bg-inset px-2.5 text-meta text-muted-foreground">
                            <Icon name="lock" className="size-3" />
                            <bdi dir="ltr" lang="en">
                                {shop.host}
                            </bdi>
                        </span>
                    </div>
                    <div className="relative aspect-[16/9] w-full bg-inset">
                        {/* oxlint-disable-next-line nextjs/no-img-element -- the template's 960px sample, lazy inside a mock page chunk; next/image adds a loader for no gain */}
                        <img
                            src="/template-previews/bazaar.webp"
                            alt=""
                            width={960}
                            height={600}
                            loading="lazy"
                            decoding="async"
                            className="absolute inset-0 size-full object-cover object-top"
                        />
                    </div>
                </figure>
            </div>
            <div className="flex items-center gap-6 px-5 py-4">
                <ShopMark big />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold text-foreground-heading text-heading">{shop.name}</span>
                    <span className="truncate text-muted-foreground text-ui">گوشی و لپ‌تاپ اصل، با گارانتی</span>
                </div>
                <dl className="flex gap-6">
                    <div className="flex flex-col gap-1">
                        <dt className="text-meta text-muted-foreground">رنگ برند</dt>
                        <dd>
                            <span className={`block size-5 rounded-full border border-border ${BRAND}`} />
                        </dd>
                    </div>
                    <div className="flex flex-col gap-1">
                        <dt className="text-meta text-muted-foreground">قالب</dt>
                        <dd className="font-medium text-ui">بازار</dd>
                    </div>
                </dl>
            </div>
            <p className="flex items-start gap-2 border-border-subtle border-t px-4 py-3 text-meta text-muted-foreground">
                <Icon name="info" className="mt-px size-3.5 shrink-0 text-faint" />
                تصویر بالا نمونهٔ قالب بازار است؛ فروشگاه شما با نام، لوگو، رنگ و بخش‌های خودتان دیده می‌شود.
            </p>
        </section>
    );
}

function StatusRow({ term, children }: { term: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
            <dt className="text-meta text-muted-foreground">{term}</dt>
            <dd className="flex flex-col gap-1">{children}</dd>
        </div>
    );
}

const TILES: readonly (readonly [string, string, PageGlyph])[] = [
    ["صفحهٔ اصلی", "۹ بخش", "externalLink"],
    ["صفحهٔ محصول", "۵ بخش", "externalLink"],
    ["فهرست و دسته‌ها", "۳ بخش", "externalLink"],
    ["صفحه‌های محتوایی", "۶ صفحه", "arrowEnd"],
];

const RELATED: readonly (readonly [PageGlyph, string, string])[] = [
    ["fileText", "صفحه‌ها", "درباره ما، تماس، قوانین و صفحه‌های کمپین"],
    ["percent", "پیشنهادهای ویژه", "ردیف پیشنهادهای ویژه در صفحهٔ اصلی"],
    ["layers", "مجموعه‌ها", "ردیف‌های مجموعه در صفحهٔ اصلی"],
    ["image", "تصویرهای طراحی", "بنرها، لوگو و تصویرهای به‌کاررفته در طراحی"],
];

export default function DesignPage() {
    return (
        <Page gap="gap-6">
            <PageHeader title="طراحی فروشگاه" subtitle="ظاهر فروشگاه، آنچه منتشر شده و آنچه در انتظار انتشار است">
                <Btn icon="externalLink">مشاهدهٔ فروشگاه</Btn>
                <Primary icon="palette">ویرایش ظاهر فروشگاه</Primary>
            </PageHeader>
            <div className="grid grid-cols-[minmax(0,1fr)_17rem] items-start gap-4">
                <div className="flex min-w-0 flex-col gap-4">
                    <PreviewCard />
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-0.5">
                            <span className="font-semibold text-body text-foreground-heading">کدام صفحه را طراحی کنید؟</span>
                            <span className="text-muted-foreground text-ui">ویرایشگر روی همان صفحه باز می‌شود.</span>
                        </div>
                        <ul className="grid grid-cols-4 gap-3">
                            {TILES.map(([title, meta, icon]) => (
                                <li
                                    key={title}
                                    className="group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors duration-150 hover:border-border-strong hover:duration-0"
                                >
                                    <span className="block border-border-subtle border-b bg-inset p-3 group-hover:bg-accent">
                                        <span className="mx-auto flex aspect-[8/5] flex-col gap-1.5 rounded-sm bg-illo-paper p-2">
                                            <span className="h-1/3 rounded-sm bg-mk-preset-teal-market" />
                                            <span className="grid flex-1 grid-cols-4 gap-1">
                                                {[0, 1, 2, 3].map((cell) => (
                                                    <span key={cell} className="rounded-sm bg-illo-shade" />
                                                ))}
                                            </span>
                                        </span>
                                    </span>
                                    <span className="flex items-start gap-2 p-3">
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate font-medium text-ui">{title}</span>
                                            <span className="truncate text-meta text-muted-foreground">{meta}</span>
                                        </span>
                                        <Icon name={icon} className="size-3.5 text-faint" />
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="grid grid-cols-[16rem_minmax(0,1fr)] gap-4">
                        <Card title="قالب فروشگاه" action={<span className="font-medium text-link text-ui">تغییر قالب</span>}>
                            <div className="flex items-center gap-3">
                                <span className="relative aspect-[8/5] w-20 overflow-hidden rounded-sm border border-border-subtle bg-inset" />
                                <span className="flex flex-col items-start gap-1">
                                    <span className="font-medium text-ui">بازار</span>
                                    <Label>قابل طراحی</Label>
                                </span>
                            </div>
                        </Card>
                        <Card title="آنچه ظاهر فروشگاه را می‌سازد">
                            <ul className="-mx-2 grid grid-cols-2 gap-x-4">
                                {RELATED.map(([icon, label, hint]) => (
                                    <li key={label} className="group flex items-start gap-3 rounded-md px-2 py-2 hover:bg-accent">
                                        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                                            <Icon name={icon} className="size-4 text-muted-foreground" />
                                        </span>
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="font-medium text-ui">{label}</span>
                                            <span className="text-meta text-muted-foreground">{hint}</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    </div>
                </div>
                <div className="flex flex-col gap-4">
                    <Card title="وضعیت انتشار">
                        <dl className="flex flex-col divide-y divide-border-subtle">
                            <StatusRow term="روی فروشگاه">
                                <span className="flex items-center gap-2">
                                    <span className="font-semibold text-body">نسخهٔ {num(7)}</span>
                                    <Badge tone="success">منتشرشده</Badge>
                                </span>
                                <span className="text-meta text-muted-foreground">۲ روز پیش · محمد</span>
                            </StatusRow>
                            <StatusRow term="پیش‌نویس">
                                <span>
                                    <Badge tone="warning">تغییرات منتشرنشده</Badge>
                                </span>
                                <span className="text-meta text-muted-foreground">آخرین ویرایش امروز، ۱۰:۱۲ · محمد</span>
                            </StatusRow>
                        </dl>
                        <p className="text-meta text-muted-foreground">
                            انتشار تغییرات در خود ویرایشگر انجام می‌شود؛ تا منتشر نکنید خریداران چیزی نمی‌بینند.
                        </p>
                    </Card>
                    <Card
                        title="نسخه‌های منتشرشده"
                        action={
                            <span className="inline-flex h-4.5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
                                {num(7)}
                            </span>
                        }
                    >
                        <ol className="divide-y divide-border-subtle">
                            {[
                                [7, "۲ روز پیش · محمد", true],
                                [6, "۸ آذر · محمد", false],
                                [5, "۱ آذر · محمد", false],
                            ].map(([version, stamp, current]) => (
                                <li key={String(version)} className="flex flex-col gap-0.5 py-2.5 first:pt-0">
                                    <span className="flex items-center gap-2">
                                        <span className="font-medium text-ui">نسخهٔ {num(Number(version))}</span>
                                        {current === true && <Badge tone="success">فعلی</Badge>}
                                    </span>
                                    <span className="text-meta text-muted-foreground">{stamp}</span>
                                </li>
                            ))}
                        </ol>
                    </Card>
                </div>
            </div>
        </Page>
    );
}
