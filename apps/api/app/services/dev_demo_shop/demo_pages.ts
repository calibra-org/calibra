import { validatePageDocument } from "@raayti/composer";
import type { DesignDocument, PageDocument } from "@raayti/composer";
import { FOOTER_ABOUT, FOOTER_CONTACT, FOOTER_LINKS } from "@raayti/composer/bazaar";
import { manifestFor } from "@raayti/composer/registry";
import { DateTime } from "luxon";

import ShopPage from "#models/shop_page";
import { draftDocument, loadDraft, publishDocument, writeDraft } from "#services/composer/design_service";
import { publishPageDocument, writePageDraft } from "#services/pages/page_design_service";
import { createRecommendedPages } from "#services/pages/page_service";

/** What a sample shop says about itself on its pages and in its footer. */
export interface DemoPagesShop {
    slug: string;
    name: string;
    tagline: string;
    about: string;
}

/** A number no line can have and a sample street: nobody real is ever called or visited. */
const PHONE = "02100000000";
const ADDRESS = "تهران، خیابان نمونه، پلاک ۱";
const HOURS = "شنبه تا پنجشنبه، ۹ تا ۱۸";

const emailOf = (shop: DemoPagesShop) => `support@${shop.slug}.raayti.dev`;

/** The words that replace each blank the recommended pages leave for the merchant. */
function blanksFor(shop: DemoPagesShop): Record<string, string> {
    return {
        "یک جمله دربارهٔ فروشگاه": shop.tagline,
        "فروشگاه چطور و چرا شروع شد": shop.about,
        "کالاها و مشتریان فروشگاه": `${shop.name} برای کسانی است که کیفیت برایشان مهم است و می‌خواهند با خیال راحت و قیمت روشن خرید کنند.`,
        "راه رسیدگی به شکایات": `به ${emailOf(shop)} ایمیل بزنید؛ حداکثر تا دو روز کاری پاسخ می‌دهیم`,
        "راه ثبت شکایت": `از راه ایمیل ${emailOf(shop)}. حداکثر تا دو روز کاری پاسخ می‌دهیم.`,
        "نام فروشگاه": shop.name,
        "نحوهٔ اطلاع‌رسانی و بازپرداخت": "با شما تماس می‌گیریم و مبلغ همان کالا را کامل برمی‌گردانیم",
        "با / بدون": "با",
        "درگاه پرداخت اینترنتی": "درگاه پرداخت اینترنتی",
        "پرداخت در محل، اگر فعال است": "کیف پول و کد تخفیف فروشگاه",
        "کارت به کارت یا واریز به حساب، اگر فعال است": "واریز به حساب برای سفارش‌های سازمانی",
        "شرایط گارانتی کالاها": "اگر کالایی گارانتی داشته باشد، مدت و شرایط آن در صفحهٔ همان کالا نوشته شده است.",
        "حدود مسئولیت فروشگاه": "فروشگاه مسئول سالم رسیدن کالا و درستی مشخصات آن است.",
        "راه تماس برای شکایت": emailOf(shop),
        "اطلاعات دیگر": "دیدگاه‌هایی که برای کالاها می‌نویسید",
        "کاربردهای دیگر": "از اطلاعات شما استفادهٔ دیگری نمی‌کنیم.",
        "موارد دیگر": "اطلاعات شما را نمی‌فروشیم.",
        "مدت و روش نگهداری اطلاعات":
            "اطلاعات سفارش‌ها را تا زمانی که قانون لازم بداند نگه می‌داریم و فقط همکاران پشتیبانی به آن دسترسی دارند.",
        "راه تماس": emailOf(shop),
        "مهلت فروشگاه، اگر بیشتر است": "مهلت فروشگاه ما ۷ روز کاری است.",
        "نشانی یا روش ارسال بازگشتی": "نشانی‌ای که پشتیبانی برایتان می‌فرستد",
        "شرایط کالا هنگام بازگشت، مثلاً سالم و بدون استفاده": "کالا سالم و استفاده‌نشده باشد",
        "همراه با جعبه و برچسب اصلی": "جعبه و برچسب اصلی همراهش باشد",
        "مثلاً کالاهای بهداشتی بازشده": "کالاهای بهداشتی یا خوراکی که بسته‌شان باز شده است",
        مدت: "سه روز کاری",
        "روش بازپرداخت": "همان کارتی که با آن پرداخت کرده‌اید",
        "پست پیشتاز": "پست پیشتاز",
        "پیک (فقط تهران)": "پیک (فقط تهران)",
        تیپاکس: "تیپاکس",
        "هزینه‌ها و شرط ارسال رایگان": "هزینهٔ ارسال به شهر و وزن سفارش بستگی دارد و پیش از پرداخت نشان داده می‌شود.",
        "زمان آماده‌سازی و تحویل در تهران و شهرستان‌ها":
            "سفارش‌ها یک روز کاری آماده می‌شوند. تحویل در تهران ۱ تا ۲ روز و در شهرهای دیگر ۲ تا ۵ روز کاری طول می‌کشد.",
    };
}

/** `value` with every `⟦blank⟧` in its strings filled; a blank without words throws, so none is ever published. */
export function fillBlanks<T>(value: T, words: Record<string, string>): T {
    if (typeof value === "string")
        return value.replace(/⟦([^⟧]*)⟧/g, (_, blank: string) => {
            const word = words[blank];
            if (word === undefined) throw new Error(`demo pages: no words for the blank "${blank}"`);
            return word;
        }) as T;
    if (Array.isArray(value)) return value.map((entry) => fillBlanks(entry, words)) as T;
    if (value && typeof value === "object")
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fillBlanks(entry, words)])) as T;
    return value;
}

/** `document` with the shop's contact details, its story and a column of its pages in the footer. */
function withFooter(document: DesignDocument, shop: DemoPagesShop, pages: ReadonlyArray<{ id: number; slug: string }>) {
    const next = structuredClone(document);
    for (const section of next.site.zones.footer ?? []) {
        if (section.type === FOOTER_CONTACT.type)
            section.settings = {
                ...section.settings,
                phones: [PHONE],
                email: emailOf(shop),
                hours: { fa: HOURS },
                address: { fa: ADDRESS },
            };
        if (section.type === FOOTER_ABOUT.type)
            section.settings = { ...section.settings, title: { fa: `درباره ${shop.name}` }, body: { fa: shop.about } };
        if (section.type === FOOTER_LINKS.type) {
            const columns = ((section.settings.columns ?? []) as Array<{ id: string }>).filter(
                (column) => column.id !== "fc_pages",
            );
            const links = pages.map((page) => ({
                id: `fl_page_${page.slug}`,
                link: { v: 1, kind: "shop_page", id: page.id },
            }));
            section.settings = {
                ...section.settings,
                columns: [...columns, { id: "fc_pages", title: { fa: `با ${shop.name}` }, source: "links", links }],
            };
        }
    }
    return next;
}

/**
 * LOCAL-DEV ONLY. Writes and publishes the current shop's recommended pages (about, contact, terms,
 * privacy, returns, shipping) and links them from its footer, through the same services the panel
 * uses. A page the shop already has is left alone. Returns how many pages were published.
 */
export async function seedDemoPages(shop: DemoPagesShop, template: string): Promise<number> {
    const manifest = manifestFor(template);
    if (!manifest) return 0;
    const words = blanksFor(shop);
    const { created } = await createRecommendedPages(null, template, manifest, null);
    for (const page of created) {
        const document = fillBlanks(page.draft as PageDocument, words);
        const checked = validatePageDocument(document, manifest);
        if (checked.errors.length > 0)
            throw new Error(`demo pages: "${page.slug}" was refused: ${JSON.stringify(checked.errors.slice(0, 3))}`);
        await writePageDraft(page, document, null);
        await publishPageDocument(page, document, null, { source: "publish", note: "Demo pages", show: true });
    }
    const live = await ShopPage.query().whereNull("deleted_at").where("visible", true).orderBy("id");
    const links = live.map((page) => ({ id: Number(page.id), slug: page.slug }));
    const design = await loadDraft(template, manifest, shop.name, null, true);
    const document = withFooter(draftDocument(design, manifest), shop, links);
    await writeDraft(design, document, null);
    await publishDocument(design, document, null, { source: "publish", note: `Demo pages ${DateTime.utc().toISODate()}` });
    return created.length;
}
