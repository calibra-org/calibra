import type { TicketPriority, TicketStatus } from "#services/support/ticket_rules";

/**
 * Raayti Support's starter catalog (`docs/support.md` §2–§3): teams, topics, help snippets and
 * macros the SYSTEM seed inserts once (`support_seeder.ts`). Everything here is operator-editable in
 * the console afterwards; the seed never overwrites or re-adds a row. Persian is the main language
 * (`fa`); English is kept for the `en` build of the dashboard.
 */

/** A localized label. */
export interface LocalizedName {
    fa: string;
    en: string;
}

/** A topic-specific question shown after the topic is known (at most 3 per topic). */
export interface CategoryField {
    key: string;
    kind: "gateway" | "domain" | "order" | "text" | "textarea";
    label: LocalizedName;
    required: boolean;
}

export interface DefaultTeam {
    key: string;
    name: LocalizedName;
}

export interface DefaultCategory {
    key: string;
    name: LocalizedName;
    icon: string;
    keywords: string[];
    routePrefixes: string[];
    fields: CategoryField[];
    defaultTeam: string;
    defaultPriority: TicketPriority;
}

export interface DefaultSnippet {
    key: string;
    categoryKey: string | null;
    title: string;
    body: string;
    keywords: string[];
    routePrefix: string | null;
}

/** What a macro does besides inserting its text (§3 "v1 actions"). */
export interface MacroActions {
    status?: TicketStatus;
    priority?: TicketPriority;
    tags?: string[];
    team?: string;
}

export interface DefaultMacro {
    key: string;
    categoryKey: string | null;
    title: string;
    body: string;
    actions: MacroActions;
}

/** The fallback topic every unclassified ticket gets. */
export const FALLBACK_CATEGORY_KEY = "other";

/**
 * Where the start page's «پیشنهاد یا بازخورد» goes when the text is not a feature request (starter
 * set 2): praise, a complaint about the product or the service, an idea that is not a feature.
 */
export const FEEDBACK_CATEGORY_KEY = "feedback";

/** The fallback team for routing. */
export const FALLBACK_TEAM_KEY = "general";

export const DEFAULT_TEAMS: readonly DefaultTeam[] = [
    { key: "billing", name: { fa: "مالی و صورت‌حساب", en: "Billing" } },
    { key: "technical", name: { fa: "فنی", en: "Technical" } },
    { key: "domains", name: { fa: "دامنه و DNS", en: "Domains & DNS" } },
    { key: "storefront", name: { fa: "فروشگاه و طراحی", en: "Storefront & design" } },
    { key: "onboarding", name: { fa: "راه‌اندازی", en: "Onboarding" } },
    { key: "general", name: { fa: "عمومی", en: "General" } },
];

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
    {
        key: "payments",
        name: { fa: "پرداخت و درگاه", en: "Payments & gateways" },
        icon: "credit-card",
        keywords: [
            "پرداخت",
            "درگاه",
            "تراکنش",
            "زرین پال",
            "زرینپال",
            "زیبال",
            "بانک",
            "کارت",
            "واریز",
            "برگشت وجه",
            "استرداد",
            "پول",
            "payment",
            "gateway",
            "zarinpal",
            "zibal",
        ],
        routePrefixes: ["/settings/payments", "/payments"],
        fields: [
            { key: "gateway", kind: "gateway", label: { fa: "کدام درگاه؟", en: "Which gateway?" }, required: false },
            { key: "order", kind: "order", label: { fa: "سفارش یا تراکنش", en: "Order or transaction" }, required: false },
        ],
        defaultTeam: "technical",
        defaultPriority: "high",
    },
    {
        key: "domains",
        name: { fa: "دامنه و SSL", en: "Domains & SSL" },
        icon: "globe",
        keywords: [
            "دامنه",
            "دامین",
            "ssl",
            "https",
            "گواهی",
            "dns",
            "cname",
            "رکورد",
            "ns",
            "نیم سرور",
            "آدرس سایت",
            "باز نمیشه",
            "domain",
            "certificate",
        ],
        routePrefixes: ["/settings/domains"],
        fields: [{ key: "domain", kind: "domain", label: { fa: "کدام دامنه؟", en: "Which domain?" }, required: false }],
        defaultTeam: "domains",
        defaultPriority: "normal",
    },
    {
        key: "orders",
        name: { fa: "سفارش و ارسال", en: "Orders & shipping" },
        icon: "package",
        keywords: [
            "سفارش",
            "ارسال",
            "پست",
            "تیپاکس",
            "پیک",
            "مرسوله",
            "کد رهگیری",
            "فاکتور",
            "مرجوعی",
            "بازگشت کالا",
            "هزینه ارسال",
            "order",
            "shipping",
        ],
        routePrefixes: ["/orders", "/returns", "/settings/shipping"],
        fields: [{ key: "order", kind: "order", label: { fa: "کدام سفارش؟", en: "Which order?" }, required: false }],
        defaultTeam: "general",
        defaultPriority: "normal",
    },
    {
        key: "catalog",
        name: { fa: "محصولات و انبار", en: "Products & inventory" },
        icon: "boxes",
        keywords: [
            "محصول",
            "کالا",
            "انبار",
            "موجودی",
            "قیمت",
            "تنوع",
            "دسته بندی",
            "برند",
            "ویژگی",
            "تصویر",
            "عکس",
            "ایمپورت",
            "اکسل",
            "csv",
            "product",
            "stock",
        ],
        routePrefixes: ["/products", "/categories", "/brands", "/attributes", "/inventory", "/media"],
        fields: [],
        defaultTeam: "technical",
        defaultPriority: "normal",
    },
    {
        key: "storefront",
        name: { fa: "ظاهر و قالب فروشگاه", en: "Storefront design" },
        icon: "palette",
        keywords: [
            "قالب",
            "ظاهر",
            "طراحی",
            "بنر",
            "اسلایدر",
            "صفحه اصلی",
            "رنگ",
            "لوگو",
            "منو",
            "فوتر",
            "فونت",
            "موبایل",
            "theme",
            "design",
        ],
        routePrefixes: ["/storefront", "/pages", "/posts"],
        fields: [],
        defaultTeam: "storefront",
        defaultPriority: "normal",
    },
    {
        key: "billing",
        name: { fa: "اشتراک و صورت‌حساب", en: "Subscription & billing" },
        icon: "receipt",
        keywords: [
            "اشتراک",
            "تمدید",
            "صورتحساب",
            "صورت حساب",
            "پلن",
            "هزینه اشتراک",
            "دوره آزمایشی",
            "فاکتور رایتی",
            "پرداخت اشتراک",
            "billing",
            "subscription",
            "plan",
            "invoice",
        ],
        routePrefixes: ["/settings/billing", "/billing"],
        fields: [],
        defaultTeam: "billing",
        defaultPriority: "normal",
    },
    {
        key: "access",
        name: { fa: "حساب و دسترسی اعضا", en: "Account & team access" },
        icon: "users",
        keywords: [
            "ورود",
            "رمز",
            "رمز عبور",
            "کد تایید",
            "پیامک",
            "عضو",
            "اعضا",
            "دسترسی",
            "دعوت",
            "نقش",
            "مالک",
            "login",
            "password",
            "invite",
        ],
        routePrefixes: ["/settings/team", "/settings/members", "/profile"],
        fields: [],
        defaultTeam: "general",
        defaultPriority: "normal",
    },
    {
        key: "feature_request",
        name: { fa: "درخواست قابلیت", en: "Feature request" },
        icon: "lightbulb",
        keywords: ["پیشنهاد", "قابلیت", "امکان", "اضافه کنید", "کاش", "ای کاش", "لطفا اضافه", "feature", "suggestion"],
        routePrefixes: [],
        fields: [
            {
                key: "sales_impact",
                kind: "textarea",
                label: { fa: "این قابلیت چطور به فروش شما کمک می‌کند؟", en: "How would this help your sales?" },
                required: false,
            },
        ],
        defaultTeam: "general",
        defaultPriority: "low",
    },
    {
        key: FEEDBACK_CATEGORY_KEY,
        name: { fa: "نظر و بازخورد", en: "Feedback" },
        icon: "message-square",
        keywords: ["بازخورد", "نظر", "انتقاد", "تشکر", "ممنون", "پیشنهاد بهبود", "feedback"],
        routePrefixes: [],
        fields: [],
        defaultTeam: "general",
        defaultPriority: "low",
    },
    {
        key: FALLBACK_CATEGORY_KEY,
        name: { fa: "سایر", en: "Other" },
        icon: "life-buoy",
        keywords: [],
        routePrefixes: [],
        fields: [],
        defaultTeam: FALLBACK_TEAM_KEY,
        defaultPriority: "normal",
    },
];

export const DEFAULT_SNIPPETS: readonly DefaultSnippet[] = [
    {
        key: "payments-gateway-enable",
        categoryKey: "payments",
        title: "درگاه پرداخت در صفحه پرداخت دیده نمی‌شود",
        body: "در **تنظیمات ← پرداخت**، درگاه را باز کنید و مطمئن شوید «فعال» روشن است و کد پذیرنده درست وارد شده. حالت آزمایشی (sandbox) روی فروشگاه واقعی کار نمی‌کند.",
        keywords: ["درگاه", "فعال", "نمایش", "صفحه پرداخت", "sandbox"],
        routePrefix: "/settings/payments",
    },
    {
        key: "payments-pending",
        categoryKey: "payments",
        title: "مبلغ کسر شده ولی سفارش «در انتظار پرداخت» مانده",
        body: "بانک گاهی تأیید را با تأخیر می‌فرستد. سفارش تا ۳۰ دقیقه خودکار بررسی می‌شود؛ اگر بعد از آن هنوز پرداخت‌نشده است، شماره سفارش را در تیکت بفرستید.",
        keywords: ["کسر", "کم شد", "پرداخت نشده", "در انتظار پرداخت", "برگشت"],
        routePrefix: "/orders",
    },
    {
        key: "domains-dns",
        categoryKey: "domains",
        title: "اتصال دامنه: کدام رکورد را بسازم؟",
        body: "برای دامنهٔ اصلی رکورد A و برای `www` رکورد CNAME را همان‌طور که در **تنظیمات ← دامنه‌ها** نشان داده شده بسازید. تغییر DNS ممکن است تا چند ساعت طول بکشد؛ گواهی SSL پس از تأیید دامنه خودکار صادر می‌شود.",
        keywords: ["dns", "رکورد", "cname", "اتصال دامنه", "ssl", "گواهی"],
        routePrefix: "/settings/domains",
    },
    {
        key: "orders-shipping-cost",
        categoryKey: "orders",
        title: "هزینهٔ ارسال درست محاسبه نمی‌شود",
        body: "در **تنظیمات ← ارسال** منطقه‌ها و روش‌های ارسال را بررسی کنید. هر استان باید در یک منطقه باشد و روش ارسال آن منطقه فعال باشد.",
        keywords: ["هزینه ارسال", "منطقه", "روش ارسال", "پست"],
        routePrefix: "/settings/shipping",
    },
    {
        key: "catalog-import",
        categoryKey: "catalog",
        title: "ورود محصولات با فایل اکسل",
        body: "از **محصولات ← ورود از فایل** نمونهٔ فایل را بگیرید و ستون‌ها را مطابق آن پر کنید. ردیف‌های خطادار در گزارش پایان کار با دلیلشان فهرست می‌شوند.",
        keywords: ["ایمپورت", "اکسل", "csv", "ورود محصولات", "فایل"],
        routePrefix: "/products",
    },
    {
        key: "storefront-publish",
        categoryKey: "storefront",
        title: "تغییرات طراحی در سایت دیده نمی‌شود",
        body: "تغییرات ویرایشگر تا وقتی «انتشار» را نزنید فقط پیش‌نویس است. بعد از انتشار، سایت حداکثر چند دقیقه بعد به‌روز می‌شود.",
        keywords: ["طراحی", "انتشار", "تغییرات", "دیده نمیشه", "بنر"],
        routePrefix: "/storefront",
    },
    {
        key: "access-invite",
        categoryKey: "access",
        title: "دعوت عضو جدید به فروشگاه",
        body: "در **تنظیمات ← اعضا** ایمیل همکار را وارد کنید. لینک دعوت ۷ روز معتبر است و همکار باید با همان ایمیل وارد شود.",
        keywords: ["دعوت", "عضو", "همکار", "دسترسی"],
        routePrefix: "/settings/team",
    },
    {
        key: "billing-renew",
        categoryKey: "billing",
        title: "تمدید اشتراک",
        body: "از **تنظیمات ← اشتراک** صورت‌حساب باز را پرداخت کنید. پس از پرداخت، اشتراک بلافاصله تمدید می‌شود.",
        keywords: ["تمدید", "اشتراک", "صورتحساب", "پرداخت اشتراک"],
        routePrefix: "/settings/billing",
    },
];

export const DEFAULT_MACROS: readonly DefaultMacro[] = [
    {
        key: "ask-details",
        categoryKey: null,
        title: "درخواست جزئیات بیشتر",
        body: "{{member.first_name|همکار گرامی}}، سلام.\nبرای بررسی دقیق‌تر لطفاً این موارد را بفرستید:\n- مراحلی که انجام دادید\n- چیزی که انتظار داشتید\n- چیزی که اتفاق افتاد (اگر می‌شود با تصویر صفحه)\n\n{{agent.first_name}} از تیم رایتی",
        actions: { status: "awaiting_customer" },
    },
    {
        key: "escalate-engineering",
        categoryKey: null,
        title: "ارجاع به تیم فنی",
        body: "{{member.first_name|همکار گرامی}}، سلام.\nموضوع را برای بررسی به تیم فنی فرستادیم و نتیجه را در همین تیکت خبر می‌دهیم.\n\n{{agent.first_name}} از تیم رایتی",
        actions: { status: "on_hold", team: "technical", tags: ["engineering"] },
    },
    {
        key: "confirm-solved",
        categoryKey: null,
        title: "مشکل برطرف شد",
        body: "{{member.first_name|همکار گرامی}}، سلام.\nمشکل برطرف شد. اگر هنوز چیزی درست کار نمی‌کند، همین‌جا پاسخ دهید تا تیکت دوباره باز شود.\n\n{{agent.first_name}} از تیم رایتی",
        actions: { status: "solved" },
    },
    {
        key: "domain-dns-check",
        categoryKey: "domains",
        title: "بررسی رکوردهای دامنه",
        body: "{{member.first_name|همکار گرامی}}، سلام.\nرکوردهای DNS دامنهٔ {{shop.domain}} هنوز به رایتی اشاره نمی‌کنند. لطفاً رکوردها را مطابق **تنظیمات ← دامنه‌ها** بسازید؛ پس از اعمال، گواهی SSL خودکار صادر می‌شود.\n\n{{agent.first_name}} از تیم رایتی",
        actions: { status: "awaiting_customer", tags: ["dns"] },
    },
    {
        key: "feature-logged",
        categoryKey: "feature_request",
        title: "درخواست قابلیت ثبت شد",
        body: "{{member.first_name|همکار گرامی}}، سلام.\nپیشنهادتان را ثبت کردیم. وقتی این قابلیت آماده شود، در همین تیکت خبرتان می‌کنیم.\n\n{{agent.first_name}} از تیم رایتی",
        actions: { status: "solved", priority: "low", tags: ["feature-request"] },
    },
];
