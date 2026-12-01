import { LINK_VERSION, type LinkValue } from "@calibra/links";

import { newSectionId } from "../../core/ids";
import type { PagePreset, SectionDefinition } from "../../core/manifest";
import type { FaqItem, LocalizedRich, RichBlock, RichDoc, RichRun } from "../../core/rich";
import type { IconItem, LocalizedText, PageComposition, SectionInstance, TextLocale } from "../../core/types";

import { IMAGE_BANNER } from "./banners";
import { CONTACT_DETAILS, FAQ, PAGE_HEADING, RICH_TEXT } from "./content";
import { COLLECTION_RAIL, DEALS_RAIL, SERVICE_BADGES, STORY } from "./home";
import { CAT_TEXT } from "./listing";
import { instance } from "./shared";

/**
 * Starter pages. The copy is data, because it becomes the merchant's own stored content. Persian
 * copy is always seeded; English only when the owner gave an English title (`locales` includes
 * `en`). Anything the merchant must fill in is wrapped in `⟦…⟧`: a page holding one cannot be
 * published (eNamad: nothing fake may ship). Legal pages are structure plus blanks, never finished
 * legal text; the editor adds a "have it reviewed" disclaimer as a hint, never as stored text.
 */

type Locales = readonly TextLocale[];

/** A localized text with `en` only when English is seeded. */
function text(locales: Locales, fa: string, en: string): LocalizedText {
    return locales.includes("en") ? { fa, en } : { fa };
}

/** One outline section of a rich text: a heading, its paragraphs, then a bulleted (`list`) or numbered (`steps`) list. */
interface Part {
    h?: string;
    p?: string[];
    list?: string[];
    steps?: string[];
}

function runs(value: string): RichRun[] {
    return [{ text: value }];
}

function richDoc(parts: readonly Part[]): RichDoc {
    const blocks: RichBlock[] = [];
    for (const part of parts) {
        if (part.h) blocks.push({ t: "h2", text: part.h });
        for (const paragraph of part.p ?? []) blocks.push({ t: "p", runs: runs(paragraph) });
        if (part.list) blocks.push({ t: "ul", items: part.list.map(runs) });
        if (part.steps) blocks.push({ t: "ol", items: part.steps.map(runs) });
    }
    return { v: 1, blocks };
}

function rich(locales: Locales, fa: readonly Part[], en: readonly Part[]): LocalizedRich {
    return locales.includes("en") ? { fa: richDoc(fa), en: richDoc(en) } : { fa: richDoc(fa) };
}

function faqItem(locales: Locales, q: [string, string], a: [string, string]): FaqItem {
    return { id: newSectionId("fq_"), q: text(locales, q[0], q[1]), a: text(locales, a[0], a[1]) };
}

function section(definition: SectionDefinition, settings: Record<string, unknown> = {}): SectionInstance {
    return instance(newSectionId(), definition, settings);
}

function composition(sections: SectionInstance[]): PageComposition {
    return { zones: { main: sections }, settings: {} };
}

const productsLink: LinkValue = { v: LINK_VERSION, kind: "page", key: "products" };

function heading(locales: Locales, intro: [string, string] | null, showUpdated = false): SectionInstance {
    return section(PAGE_HEADING, {
        intro: intro ? text(locales, intro[0], intro[1]) : null,
        show_updated: showUpdated,
    });
}

function badges(locales: Locales): IconItem[] {
    const item = (icon: string, title: [string, string], body: [string, string]): IconItem => ({
        icon,
        title: text(locales, title[0], title[1]),
        body: text(locales, body[0], body[1]),
    });
    return [
        item("ShieldCheck", ["کالای اصل", "Original goods"], ["ضمانت اصالت کالا", "Authenticity guaranteed"]),
        item("RotateCcw", ["۷ روز کاری بازگشت", "7 working-day returns"], ["طبق شرایط بازگشت", "Under our returns policy"]),
        item("Truck", ["ارسال سریع", "Fast shipping"], ["به سراسر کشور", "Nationwide"]),
        item("Headset", ["پشتیبانی", "Support"], ["پاسخ‌گوی شما هستیم", "We are here to help"]),
    ];
}

/* -------------------------------------------------------------------------------------------------
 * Legal outlines (structure + blanks)
 * -----------------------------------------------------------------------------------------------*/

const TERMS_FA: Part[] = [
    {
        h: "تعاریف",
        p: ["در این قوانین «فروشگاه» یعنی ⟦نام فروشگاه⟧ و «کاربر» یعنی هر کسی که از فروشگاه خرید می‌کند یا از آن بازدید می‌کند."],
    },
    { h: "پذیرش قوانین", p: ["ثبت سفارش در فروشگاه به معنای پذیرش این قوانین است."] },
    {
        h: "سفارش، موجودی و تغییر قیمت",
        p: ["سفارش پس از تأیید پرداخت ثبت می‌شود. اگر کالایی پس از ثبت سفارش ناموجود شود، ⟦نحوهٔ اطلاع‌رسانی و بازپرداخت⟧."],
    },
    {
        h: "قیمت‌ها و هزینه‌ها",
        p: ["همهٔ قیمت‌ها به تومان و ⟦با / بدون⟧ مالیات بر ارزش افزوده است. هزینهٔ ارسال در صفحهٔ پرداخت نمایش داده می‌شود."],
    },
    {
        h: "پرداخت",
        p: ["پرداخت از یکی از این راه‌ها انجام می‌شود:"],
        list: ["⟦درگاه پرداخت اینترنتی⟧", "⟦پرداخت در محل، اگر فعال است⟧", "⟦کارت به کارت یا واریز به حساب، اگر فعال است⟧"],
    },
    { h: "ارسال", p: ["زمان و روش ارسال در صفحهٔ «شرایط ارسال» آمده است."] },
    {
        h: "انصراف و بازگشت کالا",
        p: ["کاربر می‌تواند حداقل تا ۷ روز کاری پس از تحویل، طبق صفحهٔ «شرایط بازگشت کالا» از خرید انصراف دهد."],
    },
    { h: "گارانتی", p: ["⟦شرایط گارانتی کالاها⟧"] },
    { h: "مالکیت فکری", p: ["محتوای فروشگاه متعلق به ⟦نام فروشگاه⟧ است و استفادهٔ بدون اجازه از آن مجاز نیست."] },
    { h: "مسئولیت", p: ["⟦حدود مسئولیت فروشگاه⟧"] },
    {
        h: "رسیدگی به شکایات",
        p: ["شکایت خود را ابتدا با فروشگاه در میان بگذارید: ⟦راه تماس برای شکایت⟧. اگر نتیجه نگرفتید، به ترتیب:"],
        steps: [
            "پشتیبانی فروشگاه",
            "سامانهٔ اعتماد الکترونیکی (اینماد)",
            "اتحادیهٔ کسب‌وکارهای مجازی",
            "سازمان حمایت مصرف‌کنندگان و تولیدکنندگان",
            "مراجع قضایی",
        ],
    },
    { h: "تغییر قوانین", p: ["فروشگاه ممکن است این قوانین را به‌روز کند؛ تاریخ آخرین به‌روزرسانی بالای همین صفحه آمده است."] },
];

const TERMS_EN: Part[] = [
    {
        h: "Definitions",
        p: ["In these terms, “the shop” means ⟦shop name⟧ and “the user” means anyone who visits or buys from the shop."],
    },
    { h: "Acceptance", p: ["Placing an order means accepting these terms."] },
    {
        h: "Orders, stock and price changes",
        p: [
            "An order is placed once its payment is confirmed. If an item runs out after ordering, ⟦how we inform you and refund⟧.",
        ],
    },
    { h: "Prices and costs", p: ["All prices are in toman and ⟦include / exclude⟧ VAT. Shipping costs are shown at checkout."] },
    {
        h: "Payment",
        p: ["You can pay in any of these ways:"],
        list: ["⟦online payment gateway⟧", "⟦cash on delivery, if offered⟧", "⟦bank transfer, if offered⟧"],
    },
    { h: "Shipping", p: ["Shipping times and methods are described on the Shipping page."] },
    {
        h: "Cancellation and returns",
        p: ["You may cancel within at least 7 working days of delivery, as described on the Returns page."],
    },
    { h: "Warranty", p: ["⟦warranty terms⟧"] },
    { h: "Intellectual property", p: ["The shop's content belongs to ⟦shop name⟧ and may not be used without permission."] },
    { h: "Liability", p: ["⟦limits of the shop's liability⟧"] },
    {
        h: "Complaints",
        p: ["Please raise a complaint with the shop first: ⟦how to reach us⟧. If it is not resolved, in this order:"],
        steps: ["The shop's support", "eNamad", "Ecunion", "Consumer Protection Organization", "The courts"],
    },
    { h: "Changes", p: ["The shop may update these terms; the date of the last update is shown at the top of this page."] },
];

const PRIVACY_FA: Part[] = [
    {
        h: "چه اطلاعاتی جمع می‌کنیم",
        list: ["نام و نام خانوادگی", "شماره تماس", "نشانی تحویل", "سفارش‌ها و پرداخت‌ها", "⟦اطلاعات دیگر⟧"],
    },
    { h: "چرا جمع می‌کنیم", p: ["برای پردازش و ارسال سفارش و پشتیبانی. ⟦کاربردهای دیگر⟧"] },
    { h: "با چه کسانی به اشتراک می‌گذاریم", p: ["فقط با شرکت‌های ارسال و درگاه پرداخت، به اندازهٔ لازم. ⟦موارد دیگر⟧"] },
    { h: "نگهداری و امنیت", p: ["⟦مدت و روش نگهداری اطلاعات⟧"] },
    { h: "حقوق شما", p: ["برای دیدن، اصلاح یا حذف اطلاعات خود با ما تماس بگیرید: ⟦راه تماس⟧."] },
];

const PRIVACY_EN: Part[] = [
    { h: "What we collect", list: ["Your name", "Phone number", "Delivery address", "Orders and payments", "⟦other data⟧"] },
    { h: "Why we collect it", p: ["To process and ship your orders and to support you. ⟦other uses⟧"] },
    { h: "Who we share it with", p: ["Only shipping companies and the payment gateway, as far as needed. ⟦others⟧"] },
    { h: "Retention and security", p: ["⟦how long and how we keep data⟧"] },
    { h: "Your rights", p: ["To see, correct or delete your data, contact us: ⟦how to reach us⟧."] },
];

const RETURNS_FA: Part[] = [
    { h: "مهلت بازگشت", p: ["حداقل ۷ روز کاری پس از تحویل کالا. ⟦مهلت فروشگاه، اگر بیشتر است⟧"] },
    {
        h: "روش درخواست",
        steps: [
            "از بخش «سفارش‌های من» یا از راه ⟦راه تماس⟧ درخواست بازگشت ثبت کنید.",
            "کالا را با همهٔ متعلقات و فاکتور بسته‌بندی کنید.",
            "بسته را به ⟦نشانی یا روش ارسال بازگشتی⟧ بفرستید.",
        ],
    },
    { h: "شرایط", list: ["⟦شرایط کالا هنگام بازگشت، مثلاً سالم و بدون استفاده⟧", "⟦همراه با جعبه و برچسب اصلی⟧"] },
    { h: "استثناهای قانونی", p: ["فقط این موارد قابل بازگشت نیستند:"], list: ["⟦مثلاً کالاهای بهداشتی بازشده⟧"] },
    { h: "کالای اشتباه یا معیوب", p: ["اگر کالای اشتباه یا معیوب دریافت کردید، هزینهٔ بازگشت با فروشگاه است."] },
    { h: "بازپرداخت", p: ["مبلغ ظرف ⟦مدت⟧ از راه ⟦روش بازپرداخت⟧ برگردانده می‌شود."] },
];

const RETURNS_EN: Part[] = [
    { h: "Return window", p: ["At least 7 working days after delivery. ⟦the shop's window, if longer⟧"] },
    {
        h: "How to request",
        steps: [
            "Request a return from My orders or via ⟦how to reach us⟧.",
            "Pack the item with all its parts and the invoice.",
            "Send the parcel to ⟦return address or method⟧.",
        ],
    },
    { h: "Conditions", list: ["⟦condition on return, e.g. unused and undamaged⟧", "⟦with its original box and labels⟧"] },
    { h: "Legal exceptions", p: ["Only these items cannot be returned:"], list: ["⟦e.g. opened hygiene products⟧"] },
    { h: "Wrong or defective items", p: ["If you received a wrong or defective item, the shop pays for the return."] },
    { h: "Refunds", p: ["Refunds are made within ⟦time⟧ via ⟦refund method⟧."] },
];

const SHIPPING_FA: Part[] = [
    { h: "روش‌های ارسال", list: ["⟦پست پیشتاز⟧", "⟦پیک (فقط تهران)⟧", "⟦تیپاکس⟧"] },
    { h: "هزینهٔ ارسال", p: ["⟦هزینه‌ها و شرط ارسال رایگان⟧"] },
    { h: "زمان ارسال", p: ["⟦زمان آماده‌سازی و تحویل در تهران و شهرستان‌ها⟧"] },
    { h: "پیگیری مرسوله", p: ["کد رهگیری پس از ارسال برای شما فرستاده می‌شود."] },
    {
        h: "هنگام تحویل",
        p: ["لطفاً بسته را همان زمان تحویل بررسی کنید:"],
        list: [
            "بسته‌بندی سالم و بدون آسیب باشد.",
            "کالا با سفارش شما یکی باشد.",
            "هر آسیبی را همان زمان به مأمور ارسال و به ما گزارش دهید.",
        ],
    },
];

const SHIPPING_EN: Part[] = [
    { h: "Shipping methods", list: ["⟦express post⟧", "⟦courier (Tehran only)⟧", "⟦Tipax⟧"] },
    { h: "Shipping costs", p: ["⟦costs and the free-shipping threshold⟧"] },
    { h: "Delivery times", p: ["⟦preparation and delivery times⟧"] },
    { h: "Tracking", p: ["A tracking code is sent to you once your order ships."] },
    {
        h: "On delivery",
        p: ["Please check the parcel when it arrives:"],
        list: [
            "The packaging is intact.",
            "The items match your order.",
            "Report any damage to the courier and to us right away.",
        ],
    },
];

const legalBody = (locales: Locales, fa: Part[], en: Part[]) => section(RICH_TEXT, { body: rich(locales, fa, en), toc: true });

/* -------------------------------------------------------------------------------------------------
 * The presets
 * -----------------------------------------------------------------------------------------------*/

export const CONTENT_PRESETS: PagePreset[] = [
    {
        key: "blank",
        slug: "",
        title: { fa: "صفحهٔ جدید", en: "New page" },
        legal: false,
        recommended: false,
        composition: () => composition([section(PAGE_HEADING)]),
    },
    {
        key: "about",
        slug: "about",
        title: { fa: "درباره ما", en: "About us" },
        legal: false,
        recommended: true,
        composition: (locales) =>
            composition([
                heading(locales, ["⟦یک جمله دربارهٔ فروشگاه⟧", "⟦one sentence about the shop⟧"]),
                section(STORY, {
                    title: text(locales, "داستان ما", "Our story"),
                    body: text(locales, "⟦فروشگاه چطور و چرا شروع شد⟧", "⟦how and why the shop started⟧"),
                }),
                section(RICH_TEXT, {
                    body: rich(
                        locales,
                        [{ h: "چه می‌فروشیم و برای چه کسانی", p: ["⟦کالاها و مشتریان فروشگاه⟧"] }],
                        [{ h: "What we sell, and for whom", p: ["⟦the shop's products and customers⟧"] }],
                    ),
                }),
                section(SERVICE_BADGES, { items: badges(locales) }),
                section(CONTACT_DETAILS, { title: text(locales, "اطلاعات فروشگاه", "Shop details") }),
                section(CAT_TEXT, {
                    title: text(locales, "سری به فروشگاه بزنید", "Visit the shop"),
                    link: productsLink,
                    cta: text(locales, "دیدن کالاها", "Browse products"),
                }),
            ]),
    },
    {
        key: "contact",
        slug: "contact",
        title: { fa: "تماس با ما", en: "Contact us" },
        legal: false,
        recommended: true,
        composition: (locales) =>
            composition([
                heading(locales, ["از راه‌های زیر با ما در تماس باشید.", "Here is how to reach us."]),
                section(CONTACT_DETAILS, {
                    note: text(
                        locales,
                        "برای شکایت ⟦راه رسیدگی به شکایات⟧. فروشگاه هرگز رمز یا کد تأیید شما را نمی‌پرسد.",
                        "For complaints, ⟦how complaints are handled⟧. The shop never asks for your password or verification code.",
                    ),
                }),
                section(FAQ, {
                    title: text(locales, "پرسش‌های رایج", "Common questions"),
                    items: [
                        faqItem(
                            locales,
                            ["سفارشم را چطور پیگیری کنم؟", "How do I track my order?"],
                            ["از بخش «سفارش‌های من» با کد رهگیری.", "From My orders, with the tracking code."],
                        ),
                        faqItem(
                            locales,
                            ["چطور کالا را برگردانم؟", "How do I return an item?"],
                            ["طبق صفحهٔ «شرایط بازگشت کالا».", "As described on the Returns page."],
                        ),
                        faqItem(
                            locales,
                            ["شکایتم را کجا ثبت کنم؟", "Where do I file a complaint?"],
                            ["⟦راه ثبت شکایت⟧", "⟦how to file a complaint⟧"],
                        ),
                    ],
                }),
            ]),
    },
    {
        key: "faq",
        slug: "faq",
        title: { fa: "پرسش‌های متداول", en: "FAQ" },
        legal: false,
        recommended: false,
        composition: (locales) => {
            const group = (title: [string, string], q: [string, string], a: [string, string]) =>
                section(FAQ, { title: text(locales, title[0], title[1]), items: [faqItem(locales, q, a)] });
            return composition([
                heading(locales, null),
                group(
                    ["سفارش و حساب کاربری", "Ordering and account"],
                    ["چطور سفارش بدهم؟", "How do I order?"],
                    ["⟦پاسخ⟧", "⟦answer⟧"],
                ),
                group(
                    ["پرداخت", "Payment"],
                    ["چه روش‌های پرداختی دارید؟", "Which payment methods do you accept?"],
                    ["⟦پاسخ⟧", "⟦answer⟧"],
                ),
                group(["ارسال", "Shipping"], ["سفارش کی می‌رسد؟", "When will my order arrive?"], ["⟦پاسخ⟧", "⟦answer⟧"]),
                group(
                    ["بازگشت و گارانتی", "Returns and warranty"],
                    ["چطور کالا را برگردانم؟", "How do I return an item?"],
                    ["⟦پاسخ⟧", "⟦answer⟧"],
                ),
                group(["اصالت کالا", "Authenticity"], ["کالاها اصل هستند؟", "Are your products original?"], ["⟦پاسخ⟧", "⟦answer⟧"]),
            ]);
        },
    },
    {
        key: "terms",
        slug: "terms",
        title: { fa: "قوانین و مقررات", en: "Terms and conditions" },
        legal: true,
        recommended: true,
        composition: (locales) => composition([heading(locales, null, true), legalBody(locales, TERMS_FA, TERMS_EN)]),
    },
    {
        key: "privacy",
        slug: "privacy",
        title: { fa: "حریم خصوصی", en: "Privacy policy" },
        legal: true,
        recommended: true,
        composition: (locales) => composition([heading(locales, null, true), legalBody(locales, PRIVACY_FA, PRIVACY_EN)]),
    },
    {
        key: "returns",
        slug: "returns",
        title: { fa: "شرایط بازگشت کالا", en: "Returns policy" },
        legal: true,
        recommended: true,
        composition: (locales) => composition([heading(locales, null, true), legalBody(locales, RETURNS_FA, RETURNS_EN)]),
    },
    {
        key: "shipping",
        slug: "shipping",
        title: { fa: "شرایط ارسال", en: "Shipping policy" },
        legal: true,
        recommended: true,
        composition: (locales) =>
            composition([
                heading(locales, null),
                section(RICH_TEXT, { body: rich(locales, SHIPPING_FA, SHIPPING_EN) }),
                section(SERVICE_BADGES, { items: badges(locales) }),
            ]),
    },
    {
        key: "landing",
        slug: "",
        title: { fa: "صفحهٔ کمپین", en: "Campaign page" },
        legal: false,
        recommended: false,
        composition: (locales) =>
            composition([
                section(IMAGE_BANNER),
                section(COLLECTION_RAIL),
                section(DEALS_RAIL),
                section(FAQ, {
                    items: [faqItem(locales, ["⟦پرسش دربارهٔ کمپین⟧", "⟦a question about the campaign⟧"], ["⟦پاسخ⟧", "⟦answer⟧"])],
                }),
                section(CAT_TEXT, {
                    title: text(locales, "⟦دعوت به خرید⟧", "⟦call to action⟧"),
                    link: productsLink,
                    cta: text(locales, "دیدن کالاها", "Browse products"),
                }),
            ]),
    },
];

/** The preset of `key`, or `undefined`. */
export function contentPreset(key: string): PagePreset | undefined {
    return CONTENT_PRESETS.find((preset) => preset.key === key);
}
