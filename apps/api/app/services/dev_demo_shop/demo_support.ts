import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import sharp from "sharp";

import SupportTicket from "#models/support_ticket";
import { voltaTickets } from "#services/dev_demo_shop/demo_support_volta";
import { ensureOperatorPhoto } from "#services/dev_demo_shop/operator_photo";
import {
    attachmentKey,
    deleteAttachmentObject,
    isSupportStorageConfigured,
    prepareAttachment,
    putAttachment,
} from "#services/support/attachment_storage";
import { loadSlaRuntime, stampNewTicketDues } from "#services/support/sla_service";
import {
    buildSearchText,
    plainTextOf,
    type TicketImpact,
    type TicketPriority,
    type TicketStatus,
} from "#services/support/ticket_rules";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

/**
 * LOCAL-DEV ONLY. Fills Raayti Support with a realistic spread for the demo shops (aurora, mehr,
 * kasra): tickets in every status and priority across the topics, operator replies and internal
 * notes, one image attachment, a breached first-reply SLA, solved tickets with CSAT, an active
 * incident with its updates and two feature requests with their +1 tickets, plus a second console
 * operator (`support@raayti.dev`) so two operators can be signed in at once.
 *
 * Idempotent per row: a ticket is keyed by its shop + subject, an incident or feature request by
 * its title, the operator by email. `replace` deletes the seeded tickets (and their stored files)
 * first and writes them again.
 */

const OPERATOR = { email: "support@raayti.dev", password: "Passw0rd1!", name: "سارا رحیمی" } as const;

const INCIDENT = {
    title: "اختلال در صدور گواهی TLS برای دامنه‌های اختصاصی",
    body: "صدور و تمدید گواهی برای بخشی از دامنه‌های اختصاصی با تأخیر انجام می‌شود. فروشگاه روی زیردامنهٔ raayti.com بدون مشکل در دسترس است.",
    status: "identified" as const,
    categories: ["domains"],
    updates: [
        {
            status: "investigating" as const,
            hoursAgo: 5,
            body: "گزارش‌هایی دربارهٔ خطای «اتصال امن نیست» روی چند دامنهٔ اختصاصی دریافت کرده‌ایم و در حال بررسی هستیم.",
        },
        {
            status: "identified" as const,
            hoursAgo: 3,
            body: "علت پیدا شد: محدودیت موقت سرویس صدور گواهی. درخواست‌ها در صف هستند و به‌ترتیب صادر می‌شوند.",
        },
    ],
};

const FEATURES = [
    {
        key: "torob",
        title: "اتصال خودکار محصولات به ترب و ایمالز",
        body: "فهرست محصولات، قیمت و موجودی به‌صورت خودکار برای ترب و ایمالز ارسال شود.",
        status: "planned" as const,
        category: "catalog",
    },
    {
        key: "compare",
        title: "مقایسهٔ محصولات کنار هم در فروشگاه",
        body: "مشتری چند محصول یک دسته را کنار هم ببیند، با ردیف‌های متفاوت پررنگ و گزینهٔ «فقط تفاوت‌ها».",
        status: "open" as const,
        category: "storefront",
    },
    {
        key: "excel",
        title: "خروجی اکسل از گزارش فروش ماهانه",
        body: "گزارش فروش هر ماه با جزئیات سفارش‌ها و مالیات به‌صورت فایل اکسل دانلود شود.",
        status: "open" as const,
        category: "orders",
    },
];

type Author = { kind: "member"; user: number } | { kind: "operator"; operator: "owner" | "agent" };

export interface DemoMessage {
    hoursAgo: number;
    author: Author;
    body: string;
    internal?: boolean;
    attachment?: boolean;
}

export interface DemoTicket {
    tenant: string;
    requester: number;
    subject: string;
    category: string;
    priority: TicketPriority;
    impact?: TicketImpact;
    status: TicketStatus;
    team: string;
    assignee?: "owner" | "agent";
    tags?: string[];
    shared?: boolean;
    page: string;
    order?: boolean;
    incident?: boolean;
    feature?: string;
    fields?: Record<string, string>;
    csat?: { score: 1 | 2 | 3; comment: string | null };
    /** Read position: the member has read every public message (default) or none after their own. */
    unread?: boolean;
    breached?: boolean;
    messages: DemoMessage[];
}

/** The demo shops' members: aurora/mehr/kasra owners and the team@raayti.dev account in each. */
const MEMBERS = {
    auroraOwner: { tenant: "aurora", email: "admin@bulk.raayti.dev" },
    auroraTeam: { tenant: "aurora", email: "team@raayti.dev" },
    mehrOwner: { tenant: "mehr", email: "admin@mehr.raayti.dev" },
    mehrTeam: { tenant: "mehr", email: "team@raayti.dev" },
    kasraOwner: { tenant: "kasra", email: "admin@kasra.raayti.dev" },
    kasraTeam: { tenant: "kasra", email: "team@raayti.dev" },
} as const;

type MemberKey = keyof typeof MEMBERS;

function tickets(ids: Record<MemberKey, number>): DemoTicket[] {
    return [
        {
            tenant: "aurora",
            requester: ids.auroraTeam,
            subject: "پرداخت با درگاه سامان بعد از برگشت از بانک ناموفق ثبت می‌شود",
            category: "payments",
            priority: "urgent",
            impact: "feature_broken",
            status: "open",
            team: "billing",
            assignee: "agent",
            tags: ["درگاه", "سامان"],
            page: "/orders",
            order: true,
            fields: { gateway: "سامان" },
            messages: [
                {
                    hoursAgo: 30,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "سلام، از دیروز عصر چند مشتری گفته‌اند پول از حسابشان کم شده ولی سفارش در پنل «در انتظار پرداخت» مانده است. درگاه سامان است. تصویر صفحهٔ برگشت از بانک را پیوست کردم.",
                    attachment: true,
                },
                {
                    hoursAgo: 29,
                    author: { kind: "operator", operator: "agent" },
                    body: "سلام، ممنون از گزارش دقیق. لاگ تراکنش‌ها را بررسی می‌کنیم. لطفاً تا روشن شدن موضوع، سفارش‌ها را دستی لغو نکنید؛ مبلغ‌ها حداکثر تا ۷۲ ساعت به حساب مشتری برمی‌گردد یا سفارش تأیید می‌شود.",
                },
                {
                    hoursAgo: 28,
                    author: { kind: "operator", operator: "agent" },
                    body: "پاسخ verify سامان برای این تراکنش‌ها timeout خورده. با تیم فنی بانک تماس گرفتم، شمارهٔ پیگیری 88412.",
                    internal: true,
                },
                {
                    hoursAgo: 4,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "امروز صبح هم دو مورد دیگر داشتیم. خبری از بانک نشد؟",
                },
            ],
        },
        {
            tenant: "aurora",
            requester: ids.auroraTeam,
            subject: "هزینهٔ ارسال پیک برای شهرستان‌ها اشتباه حساب می‌شود",
            category: "orders",
            priority: "normal",
            status: "awaiting_customer",
            team: "technical",
            assignee: "owner",
            page: "/settings/shipping",
            unread: true,
            messages: [
                {
                    hoursAgo: 52,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "برای سفارش‌های اصفهان و شیراز هزینهٔ پیک تهران محاسبه می‌شود، در حالی که پیک را فقط برای تهران فعال کرده‌ایم.",
                },
                {
                    hoursAgo: 3,
                    author: { kind: "operator", operator: "owner" },
                    body: "سلام، تنظیمات ارسال فروشگاه را بررسی کردم. روش «پیک» روی منطقهٔ «همهٔ ایران» هم فعال است. لطفاً در **تنظیمات ← ارسال ← مناطق** تیک «همهٔ ایران» را برای پیک بردارید و نتیجه را خبر بدهید.",
                },
            ],
        },
        {
            tenant: "aurora",
            requester: ids.auroraOwner,
            subject: "بارگذاری گروهی محصولات از فایل اکسل نیمه‌کاره می‌ماند",
            category: "catalog",
            priority: "high",
            status: "new",
            team: "technical",
            tags: ["ورود-محصول"],
            page: "/products/import",
            breached: true,
            messages: [
                {
                    hoursAgo: 46,
                    author: { kind: "member", user: ids.auroraOwner },
                    body: "فایل اکسل ۴۲۰ محصولی را بارگذاری می‌کنم، بعد از حدود ۱۵۰ ردیف متوقف می‌شود و پیامی هم نمی‌دهد. دو بار امتحان کردم.",
                },
            ],
        },
        {
            tenant: "aurora",
            requester: ids.auroraTeam,
            subject: "بنر صفحهٔ اول در موبایل بریده نمایش داده می‌شود",
            category: "storefront",
            priority: "low",
            status: "solved",
            team: "storefront",
            assignee: "agent",
            page: "/storefront/composer",
            csat: { score: 3, comment: "خیلی سریع و دقیق راهنمایی کردید، ممنون." },
            messages: [
                {
                    hoursAgo: 120,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "بنر اصلی در آیفون از دو طرف بریده می‌شود و متن رویش خوانده نمی‌شود.",
                },
                {
                    hoursAgo: 118,
                    author: { kind: "operator", operator: "agent" },
                    body: "سلام، برای بنرها دو تصویر جدا (دسکتاپ و موبایل) می‌شود گذاشت. در ویرایشگر فروشگاه روی بنر بزنید و در بخش «تصویر موبایل» یک تصویر عمودی ۴:۵ بگذارید.",
                },
                {
                    hoursAgo: 117,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "درست شد، عالی بود.",
                },
                {
                    hoursAgo: 116,
                    author: { kind: "operator", operator: "agent" },
                    body: "خوشحالم که حل شد. اگر سؤال دیگری بود همین‌جا بنویسید.",
                },
            ],
        },
        {
            tenant: "aurora",
            requester: ids.auroraOwner,
            subject: "فاکتور تمدید اشتراک فصل پاییز",
            category: "billing",
            priority: "normal",
            status: "closed",
            team: "billing",
            assignee: "owner",
            page: "/billing",
            messages: [
                {
                    hoursAgo: 400,
                    author: { kind: "member", user: ids.auroraOwner },
                    body: "لطفاً فاکتور رسمی تمدید اشتراک را با نام شرکت «آرورا تجارت پارس» صادر کنید.",
                },
                {
                    hoursAgo: 396,
                    author: { kind: "operator", operator: "owner" },
                    body: "فاکتور رسمی صادر شد و در بخش صورت‌حساب‌ها قابل دانلود است.",
                },
            ],
        },
        {
            tenant: "aurora",
            requester: ids.auroraTeam,
            subject: "ارسال خودکار محصولات به ترب",
            category: "feature_request",
            priority: "low",
            status: "on_hold",
            team: "general",
            assignee: "owner",
            page: "/products",
            feature: "torob",
            fields: { sales_impact: "حدود یک‌سوم فروش ما از ترب می‌آید و الان هر روز قیمت‌ها را دستی به‌روز می‌کنیم." },
            messages: [
                {
                    hoursAgo: 200,
                    author: { kind: "member", user: ids.auroraTeam },
                    body: "می‌شود محصولات و قیمت‌ها خودکار در ترب به‌روز شوند؟",
                },
                {
                    hoursAgo: 190,
                    author: { kind: "operator", operator: "owner" },
                    body: "این قابلیت در برنامهٔ ما قرار گرفته است. تیکت شما را به آن وصل کردیم و وقتی منتشر شد همین‌جا خبر می‌دهیم.",
                },
            ],
        },
        {
            tenant: "mehr",
            requester: ids.mehrOwner,
            subject: "دامنهٔ mehr-shop.ir با خطای «اتصال امن نیست» باز می‌شود",
            category: "domains",
            priority: "high",
            impact: "shop_down",
            status: "open",
            team: "domains",
            assignee: "agent",
            page: "/settings/domains",
            incident: true,
            fields: { domain: "mehr-shop.ir" },
            messages: [
                {
                    hoursAgo: 5,
                    author: { kind: "member", user: ids.mehrOwner },
                    body: "از امروز صبح مشتری‌ها با پیغام «اتصال شما امن نیست» روبه‌رو می‌شوند و نمی‌توانند خرید کنند.",
                },
                {
                    hoursAgo: 4,
                    author: { kind: "operator", operator: "agent" },
                    body: "سلام، این مشکل مربوط به اختلال عمومی صدور گواهی است که در صفحهٔ وضعیت هم اعلام شده. گواهی دامنهٔ شما در صف صدور است. تا آن موقع فروشگاه روی آدرس mehr.raayti.com در دسترس است.",
                },
                {
                    hoursAgo: 4,
                    author: { kind: "operator", operator: "agent" },
                    body: "در فهرست صف صدور، این دامنه ردیف ۱۴ است.",
                    internal: true,
                },
            ],
        },
        {
            tenant: "mehr",
            requester: ids.mehrTeam,
            subject: "بازگشت وجه سفارش لغوشده به کارت مشتری",
            category: "payments",
            priority: "normal",
            status: "solved",
            team: "billing",
            assignee: "owner",
            page: "/orders",
            order: true,
            csat: { score: 1, comment: "پاسخ دیر رسید و مشتری ناراضی شد." },
            messages: [
                {
                    hoursAgo: 96,
                    author: { kind: "member", user: ids.mehrTeam },
                    body: "سفارشی را لغو کردیم ولی مبلغ هنوز به کارت مشتری برنگشته. باید کاری انجام دهیم؟",
                },
                {
                    hoursAgo: 70,
                    author: { kind: "operator", operator: "owner" },
                    body: "سلام، بازگشت وجه درگاه‌ها خودکار نیست. از پنل درگاه زرین‌پال گزینهٔ «استرداد» را بزنید؛ معمولاً تا ۴۸ ساعت کاری به کارت مشتری برمی‌گردد.",
                },
            ],
        },
        {
            tenant: "mehr",
            requester: ids.mehrTeam,
            subject: "دسترسی همکار انبار به بخش سفارش‌ها",
            category: "access",
            priority: "normal",
            status: "new",
            team: "general",
            page: "/settings/team",
            messages: [
                {
                    hoursAgo: 1,
                    author: { kind: "member", user: ids.mehrTeam },
                    body: "می‌خواهیم همکار انبار فقط سفارش‌ها را ببیند و به تنظیمات و گزارش مالی دسترسی نداشته باشد. کدام نقش را بدهیم؟",
                },
            ],
        },
        {
            tenant: "mehr",
            requester: ids.mehrOwner,
            subject: "گزارش فروش ماهانه با خروجی اکسل",
            category: "feature_request",
            priority: "low",
            status: "on_hold",
            team: "general",
            page: "/analytics",
            feature: "excel",
            fields: { sales_impact: "حسابدار ما هر ماه گزارش را دستی از پنل رونویسی می‌کند." },
            messages: [
                {
                    hoursAgo: 150,
                    author: { kind: "member", user: ids.mehrOwner },
                    body: "لطفاً امکان دانلود گزارش فروش ماهانه به‌صورت اکسل اضافه شود.",
                },
            ],
        },
        {
            tenant: "kasra",
            requester: ids.kasraOwner,
            subject: "سفارش‌های امروز در فهرست سفارش‌ها دیده نمی‌شوند",
            category: "orders",
            priority: "high",
            status: "open",
            team: "technical",
            assignee: "agent",
            page: "/orders",
            order: true,
            messages: [
                {
                    hoursAgo: 6,
                    author: { kind: "member", user: ids.kasraOwner },
                    body: "پیامک ثبت سفارش برای مشتری رفته ولی سفارش در فهرست سفارش‌ها نیست.",
                },
                {
                    hoursAgo: 5,
                    author: { kind: "operator", operator: "agent" },
                    body: "سلام، لطفاً فیلتر وضعیت بالای فهرست را روی «همه» بگذارید؛ سفارش‌های پرداخت‌نشده در حالت پیش‌فرض پنهان هستند. اگر باز هم نبود شمارهٔ سفارش را بفرستید.",
                },
                {
                    hoursAgo: 2,
                    author: { kind: "member", user: ids.kasraOwner },
                    body: "فیلتر روی همه است. شمارهٔ سفارش ۱۶۸۴ است.",
                },
            ],
        },
        {
            tenant: "kasra",
            requester: ids.kasraOwner,
            subject: "تغییر طرح اشتراک و صورت‌حساب شرکت",
            category: "billing",
            priority: "normal",
            status: "open",
            team: "billing",
            shared: false,
            page: "/billing",
            messages: [
                {
                    hoursAgo: 20,
                    author: { kind: "member", user: ids.kasraOwner },
                    body: "می‌خواهیم از ماه بعد طرح را ارتقا دهیم. مبلغ دقیق با کسر روزهای باقی‌مانده چقدر می‌شود؟",
                },
                {
                    hoursAgo: 18,
                    author: { kind: "operator", operator: "owner" },
                    body: "سلام، با کسر ۱۲ روز باقی‌مانده، مابه‌التفاوت حدود ۱٬۸۰۰٬۰۰۰ تومان می‌شود. پیش‌فاکتور را در بخش صورت‌حساب گذاشتیم.",
                },
                {
                    hoursAgo: 17,
                    author: { kind: "member", user: ids.kasraOwner },
                    body: "ممنون، بررسی می‌کنم و خبر می‌دهم.",
                },
            ],
        },
        {
            tenant: "kasra",
            requester: ids.kasraTeam,
            subject: "عکس محصولات بعد از بارگذاری تار می‌شوند",
            category: "catalog",
            priority: "normal",
            status: "awaiting_customer",
            team: "technical",
            assignee: "agent",
            page: "/products",
            unread: true,
            messages: [
                {
                    hoursAgo: 26,
                    author: { kind: "member", user: ids.kasraTeam },
                    body: "عکس‌هایی که با کیفیت بالا بارگذاری می‌کنیم در صفحهٔ محصول تار دیده می‌شوند.",
                },
                {
                    hoursAgo: 22,
                    author: { kind: "operator", operator: "agent" },
                    body: "سلام، ابعاد عکس اصلی چقدر است؟ برای نمایش واضح، عکس باید دست‌کم ۱۲۰۰ پیکسل عرض داشته باشد. لطفاً یکی از فایل‌ها را همین‌جا پیوست کنید.",
                },
            ],
        },
    ];
}

export interface DemoSupportResult {
    operator: "created" | "kept";
    /** The authoring operator's demo headshot: already there, just set, or not downloadable. */
    operatorPhoto: "kept" | "set" | "skipped";
    incident: number;
    features: number[];
    created: Record<string, number>;
    skipped: Record<string, number>;
    attachments: number;
}

const ago = (hours: number): Date => new Date(Date.now() - hours * 3_600_000);

/** A 960×600 PNG that reads as a bank's failed-payment return page (for the attachment). */
async function screenshotPng(): Promise<Buffer> {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600">
        <rect width="960" height="600" fill="#f4f5f7"/>
        <rect x="180" y="90" width="600" height="420" rx="16" fill="#ffffff" stroke="#d9dce1"/>
        <circle cx="480" cy="200" r="44" fill="#fde8e8"/>
        <path d="M462 182 L498 218 M498 182 L462 218" stroke="#d64545" stroke-width="8" stroke-linecap="round"/>
        <rect x="290" y="280" width="380" height="22" rx="6" fill="#2b2f36"/>
        <rect x="330" y="322" width="300" height="14" rx="5" fill="#9aa1ab"/>
        <rect x="360" y="350" width="240" height="14" rx="5" fill="#9aa1ab"/>
        <rect x="380" y="420" width="200" height="48" rx="10" fill="#3d5afe"/>
    </svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * The console's owner and a second operator to author replies. `createAgent` adds the dev operator
 * `support@raayti.dev` with its public password; staging passes `false` (no known password may ever
 * exist there), so an existing staff operator, else the owner, writes both parts.
 */
async function ensureOperator(createAgent = true): Promise<{ owner: number; agent: number; created: boolean }> {
    const admin = db.connection("postgres_admin");
    const owner = (await admin.from("platform_users").where("role", "owner").whereNull("deleted_at").orderBy("id").first()) as
        | { id: number | string }
        | undefined;
    if (!owner) throw new Error("No platform owner: run the dev seed first.");
    let created = false;
    let agent = (await admin.from("platform_users").where("email", OPERATOR.email).first()) as
        | { id: number | string }
        | undefined;
    if (!agent && !createAgent) {
        const staff = (await admin
            .from("platform_users")
            .whereNot("id", owner.id)
            .whereNull("deleted_at")
            .orderBy("id")
            .first()) as { id: number | string } | undefined;
        return { owner: Number(owner.id), agent: Number(staff?.id ?? owner.id), created: false };
    }
    if (!agent) {
        const passwordHash = await hash.use("scrypt").make(OPERATOR.password);
        const [row] = (await admin
            .table("platform_users")
            .insert({ email: OPERATOR.email, name: OPERATOR.name, password_hash: passwordHash, role: "staff" })
            .returning("id")) as Array<{ id: number | string }>;
        agent = row;
        created = true;
    }
    const technical = (await admin.from("support_teams").where("key", "technical").first()) as
        | { id: number | string }
        | undefined;
    if (technical) {
        await admin
            .table("support_team_members")
            .insert({ team_id: technical.id, platform_user_id: agent!.id, is_lead: false })
            .onConflict(["team_id", "platform_user_id"])
            .ignore();
    }
    return { owner: Number(owner.id), agent: Number(agent!.id), created };
}

async function ensureIncident(ownerId: number): Promise<number> {
    const admin = db.connection("postgres_admin");
    const existing = (await admin.from("support_incidents").where("title", INCIDENT.title).first()) as
        | { id: number | string }
        | undefined;
    if (existing) return Number(existing.id);
    const [row] = (await admin
        .table("support_incidents")
        .insert({
            title: INCIDENT.title,
            body: INCIDENT.body,
            status: INCIDENT.status,
            affected_categories: INCIDENT.categories,
            started_at: ago(5),
            created_by_platform_user_id: ownerId,
            created_at: ago(5),
            updated_at: ago(3),
        })
        .returning("id")) as Array<{ id: number | string }>;
    for (const update of INCIDENT.updates) {
        await admin.table("support_incident_updates").insert({
            incident_id: row.id,
            status: update.status,
            body: update.body,
            posted_by_platform_user_id: ownerId,
            created_at: ago(update.hoursAgo),
        });
    }
    return Number(row.id);
}

async function ensureFeatures(ownerId: number): Promise<Record<string, number>> {
    const admin = db.connection("postgres_admin");
    const out: Record<string, number> = {};
    for (const feature of FEATURES) {
        const existing = (await admin.from("support_feature_requests").where("title", feature.title).first()) as
            | { id: number | string }
            | undefined;
        if (existing) {
            out[feature.key] = Number(existing.id);
            continue;
        }
        const [row] = (await admin
            .table("support_feature_requests")
            .insert({
                title: feature.title,
                body: feature.body,
                status: feature.status,
                category_key: feature.category,
                created_by_platform_user_id: ownerId,
                created_at: ago(240),
                updated_at: ago(190),
            })
            .returning("id")) as Array<{ id: number | string }>;
        out[feature.key] = Number(row.id);
    }
    return out;
}

async function memberIds(): Promise<Record<MemberKey, number>> {
    const admin = db.connection("postgres_admin");
    const out = {} as Record<MemberKey, number>;
    for (const [key, member] of Object.entries(MEMBERS) as Array<[MemberKey, (typeof MEMBERS)[MemberKey]]>) {
        const row = (await admin
            .from("users")
            .join("tenants", "tenants.id", "users.tenant_id")
            .leftJoin("accounts", "accounts.id", "users.account_id")
            .where("tenants.slug", member.tenant)
            .whereNull("users.deleted_at")
            .whereIn("users.role", ["owner", "admin", "staff"])
            .where((q) => q.where("users.email", member.email).orWhere("accounts.email", member.email))
            .select("users.id")
            .first()) as { id: number | string } | undefined;
        if (!row) throw new Error(`No member ${member.email} in ${member.tenant}: run the dev seed first.`);
        out[key] = Number(row.id);
    }
    return out;
}

interface SeedState {
    operators: { owner: number; agent: number };
    incidentId: number;
    features: Record<string, number>;
    png: Buffer;
    attachments: number;
}

async function deleteSeeded(trx: TransactionClientContract, subjects: string[]): Promise<void> {
    const ids = (
        (await trx.from("support_tickets").whereIn("subject", subjects).select("id")) as Array<{ id: number | string }>
    ).map((row) => Number(row.id));
    if (ids.length === 0) return;
    const keys = (
        (await trx.from("support_ticket_attachments").whereIn("ticket_id", ids).select("disk_key")) as Array<{
            disk_key: string;
        }>
    ).map((row) => row.disk_key);
    await trx.from("support_tickets").whereIn("followup_of_id", ids).update({ followup_of_id: null });
    await trx.from("support_tickets").whereIn("id", ids).delete();
    for (const key of keys) await deleteAttachmentObject(key).catch(() => undefined);
}

async function insertTicket(tenantId: bigint, spec: DemoTicket, state: SeedState): Promise<void> {
    const trx = currentTrx();
    const operatorId = (who: "owner" | "agent") => state.operators[who];
    const messages = [...spec.messages].sort((a, b) => b.hoursAgo - a.hoursAgo);
    const createdAt = ago(messages[0]!.hoursAgo);
    const lastAt = ago(messages[messages.length - 1]!.hoursAgo);
    const publicMessages = messages.filter((m) => !m.internal);
    const firstOperatorReply = publicMessages.find((m) => m.author.kind === "operator");
    const lastMember = [...publicMessages].reverse().find((m) => m.author.kind === "member");
    const lastOperator = [...publicMessages].reverse().find((m) => m.author.kind === "operator");

    const runtime = await loadSlaRuntime(trx, tenantId);
    const probe = new SupportTicket();
    probe.priority = spec.priority;
    stampNewTicketDues(probe, runtime, createdAt);

    const numberRow = (await trx.rawQuery("SELECT nextval('support_ticket_number_seq') AS n")).rows[0] as { n: string | number };
    const number = Number(numberRow.n);
    const solved = spec.status === "solved" || spec.status === "closed";
    const solvedAt = solved ? ago(Math.max(messages[messages.length - 1]!.hoursAgo - 0.5, 0)) : null;
    const awaiting = spec.status === "awaiting_customer" && lastOperator ? ago(lastOperator.hoursAgo) : null;
    const firstDue = probe.firstResponseDueAt?.toJSDate() ?? null;
    const breachedAt = spec.breached && firstDue && firstDue < new Date() ? firstDue : null;

    let orderRef: Array<{ kind: string; id: number }> = [];
    if (spec.order) {
        // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data; the importer makes no document orders
        const order = (await trx.from("orders").orderBy("id", "desc").select("id").first()) as
            | { id: number | string }
            | undefined;
        if (order) orderRef = [{ kind: "order", id: Number(order.id) }];
    }

    const [ticketRow] = (await trx
        .table("support_tickets")
        .insert({
            number,
            requester_user_id: spec.requester,
            subject: spec.subject,
            category_key: spec.category,
            fields: JSON.stringify(spec.fields ?? {}),
            linked_refs: JSON.stringify(orderRef),
            context: JSON.stringify({
                page: spec.page,
                plan: "Scale",
                role: "owner",
                locale: "fa",
                screen: "1440×900",
                browser: "Chrome 131 · Windows",
                timezone: "Asia/Tehran",
            }),
            priority: spec.priority,
            impact: spec.impact ?? null,
            status: spec.status,
            team_key: spec.team,
            assignee_platform_user_id: spec.assignee ? operatorId(spec.assignee) : null,
            last_assignee_platform_user_id: spec.assignee ? operatorId(spec.assignee) : null,
            tags: spec.tags ?? [],
            channel: "dashboard",
            shared_with_shop: spec.shared ?? true,
            first_response_due_at: firstOperatorReply ? null : firstDue,
            resolution_due_at: solved ? null : (probe.resolutionDueAt?.toJSDate() ?? null),
            first_responded_at: firstOperatorReply ? ago(firstOperatorReply.hoursAgo) : null,
            sla_first_breached_at: breachedAt,
            sla_paused_since: awaiting,
            sla_policy_id: probe.slaPolicyId ?? null,
            last_message_at: lastAt,
            last_customer_message_at: lastMember ? ago(lastMember.hoursAgo) : null,
            last_operator_message_at: lastOperator ? ago(lastOperator.hoursAgo) : null,
            awaiting_since: awaiting,
            solved_at: solvedAt,
            closed_at: spec.status === "closed" ? ago(messages[messages.length - 1]!.hoursAgo - 96) : null,
            incident_id: spec.incident ? state.incidentId : null,
            feature_request_id: spec.feature ? (state.features[spec.feature] ?? null) : null,
            csat_score: spec.csat?.score ?? null,
            csat_comment: spec.csat?.comment ?? null,
            csat_at: spec.csat && solvedAt ? new Date(solvedAt.getTime() + 1_800_000) : null,
            csat_first_at: spec.csat && solvedAt ? new Date(solvedAt.getTime() + 1_800_000) : null,
            csat_operator_id: spec.csat && spec.assignee ? operatorId(spec.assignee) : null,
            search_text: buildSearchText({ number, subject: spec.subject, bodies: publicMessages.map((m) => m.body) }),
            created_at: createdAt,
            updated_at: lastAt,
        })
        .returning("id")) as Array<{ id: number | string }>;
    const ticketId = Number(ticketRow.id);

    let lastPublicId = 0;
    let lastOwnId = 0;
    for (const message of messages) {
        const member = message.author.kind === "member";
        const [row] = (await trx
            .table("support_ticket_messages")
            .insert({
                ticket_id: ticketId,
                author_kind: message.author.kind,
                author_user_id: message.author.kind === "member" ? message.author.user : null,
                author_platform_user_id: message.author.kind === "operator" ? operatorId(message.author.operator) : null,
                visibility: message.internal ? "internal" : "public",
                body: message.body,
                body_text: plainTextOf(message.body),
                source: member ? "dashboard" : "console",
                created_at: ago(message.hoursAgo),
            })
            .returning("id")) as Array<{ id: number | string }>;
        const messageId = Number(row.id);
        if (!message.internal) lastPublicId = messageId;
        if (member && message.author.kind === "member" && message.author.user === spec.requester) lastOwnId = messageId;

        if (message.attachment && isSupportStorageConfigured()) {
            const prepared = await prepareAttachment({
                bytes: state.png,
                filename: "saman-return-page.png",
                claimedMime: "image/png",
            });
            const key = attachmentKey(tenantId, ticketId);
            await putAttachment(key, prepared);
            await trx.table("support_ticket_attachments").insert({
                ticket_id: ticketId,
                message_id: messageId,
                disk_key: key,
                filename: prepared.filename,
                mime: prepared.mime,
                size: prepared.size,
                sha256: prepared.sha256,
                width: prepared.width,
                height: prepared.height,
                uploaded_by_kind: "member",
                uploaded_by_id: spec.requester,
                created_at: ago(message.hoursAgo),
            });
            state.attachments += 1;
        }
    }

    await trx.table("support_ticket_participants").insert({
        ticket_id: ticketId,
        user_id: spec.requester,
        role: "requester",
        last_read_message_id: spec.unread ? lastOwnId || null : lastPublicId || null,
        created_at: createdAt,
        updated_at: lastAt,
    });

    const events: Array<Record<string, unknown>> = [
        {
            kind: "created",
            to_value: JSON.stringify("new"),
            actor_kind: "member",
            actor_id: spec.requester,
            payload: JSON.stringify({
                channel: "dashboard",
                category: spec.category,
                priority: spec.priority,
                followup_of: null,
            }),
            internal: false,
            created_at: createdAt,
        },
    ];
    if (spec.assignee) {
        events.push({
            kind: "assignee",
            to_value: JSON.stringify(operatorId(spec.assignee)),
            actor_kind: "operator",
            actor_id: operatorId(spec.assignee),
            payload: "{}",
            internal: true,
            created_at: new Date(createdAt.getTime() + 600_000),
        });
    }
    if (breachedAt) {
        events.push({
            kind: "sla_breached",
            to_value: JSON.stringify("first_response"),
            actor_kind: "system",
            actor_id: null,
            payload: "{}",
            internal: true,
            created_at: breachedAt,
        });
    }
    if (spec.status !== "new") {
        events.push({
            kind: "status",
            from_value: JSON.stringify("new"),
            to_value: JSON.stringify(spec.status === "closed" ? "solved" : spec.status),
            actor_kind: "operator",
            actor_id: spec.assignee ? operatorId(spec.assignee) : state.operators.owner,
            payload: JSON.stringify({ by: "operator" }),
            internal: false,
            created_at: solvedAt ?? awaiting ?? lastAt,
        });
    }
    if (spec.status === "closed") {
        events.push({
            kind: "status",
            from_value: JSON.stringify("solved"),
            to_value: JSON.stringify("closed"),
            actor_kind: "system",
            actor_id: null,
            payload: JSON.stringify({ by: "auto_close" }),
            internal: false,
            created_at: ago(messages[messages.length - 1]!.hoursAgo - 96),
        });
    }
    if (spec.csat && solvedAt) {
        events.push({
            kind: "csat",
            to_value: JSON.stringify(spec.csat.score),
            actor_kind: "member",
            actor_id: spec.requester,
            payload: "{}",
            internal: false,
            created_at: new Date(solvedAt.getTime() + 1_800_000),
        });
    }
    for (const event of events) await trx.table("support_ticket_events").insert({ ticket_id: ticketId, ...event });

    if (spec.incident) {
        await trx
            .table("support_incident_subscriptions")
            .insert({ incident_id: state.incidentId, user_id: spec.requester })
            .onConflict(["incident_id", "tenant_id", "user_id"])
            .ignore();
    }
}

/** A shop's primary owner, plus `team@raayti.dev` when that account is a member (local spins). */
async function shopMemberIds(slug: string): Promise<{ owner: number; member: number }> {
    const admin = db.connection("postgres_admin");
    const base = () =>
        admin
            .from("users")
            .join("tenants", "tenants.id", "users.tenant_id")
            .leftJoin("accounts", "accounts.id", "users.account_id")
            .where("tenants.slug", slug)
            .whereNull("tenants.deleted_at")
            .whereNull("users.deleted_at");
    const owner = (await base().where("users.role", "owner").orderBy("users.id").select("users.id").first()) as
        | { id: number | string }
        | undefined;
    if (!owner) throw new Error(`No owner in ${slug}: build the shop first (dev:demo-shop --slug=${slug}).`);
    const team = (await base()
        .whereIn("users.role", ["owner", "admin", "staff"])
        .where("accounts.email", "team@raayti.dev")
        .select("users.id")
        .first()) as { id: number | string } | undefined;
    return { owner: Number(owner.id), member: Number(team?.id ?? owner.id) };
}

/** The shops with their own ticket set for `--slug` (aurora / mehr / kasra share the default set). */
const SHOP_SETS: Record<string, (slug: string, ids: { owner: number; member: number }) => DemoTicket[]> = {
    electro: voltaTickets,
};

/**
 * Seeds the support demo (see the module doc). `replace` rewrites the seeded tickets. `slug` seeds
 * only that shop's own set (Volta: `demo_support_volta.ts`) and skips the incident; `staging` never
 * creates the dev operator with its public password.
 */
export async function seedDemoSupport(
    options: { replace?: boolean; slug?: string; staging?: boolean; log?: (message: string) => void } = {},
): Promise<DemoSupportResult> {
    const shopSet = options.slug === undefined ? undefined : SHOP_SETS[options.slug];
    if (options.slug !== undefined && !shopSet) {
        throw new Error(`No support demo set for "${options.slug}" (have: ${Object.keys(SHOP_SETS).join(", ")}).`);
    }
    const operators = await ensureOperator(!options.staging);
    const photo = await ensureOperatorPhoto(operators.agent, options.log);
    const incidentId = shopSet ? 0 : await ensureIncident(operators.owner);
    const features = await ensureFeatures(operators.owner);
    const specs = shopSet ? shopSet(options.slug!, await shopMemberIds(options.slug!)) : tickets(await memberIds());
    const state: SeedState = { operators, incidentId, features, png: await screenshotPng(), attachments: 0 };
    const result: DemoSupportResult = {
        operator: operators.created ? "created" : "kept",
        operatorPhoto: photo,
        incident: incidentId,
        features: Object.values(features),
        created: {},
        skipped: {},
        attachments: 0,
    };

    const tenants = (await db
        .connection("postgres_admin")
        .from("tenants")
        .whereIn("slug", [...new Set(specs.map((spec) => spec.tenant))])
        .whereNull("deleted_at")
        .select("id", "slug")) as Array<{ id: number | string; slug: string }>;

    for (const tenant of tenants) {
        const own = specs.filter((spec) => spec.tenant === tenant.slug);
        result.created[tenant.slug] = 0;
        result.skipped[tenant.slug] = 0;
        await forEachTenant(async (tenantId) => {
            const trx = currentTrx();
            if (options.replace)
                await deleteSeeded(
                    trx,
                    own.map((spec) => spec.subject),
                );
            for (const spec of own) {
                const exists = await trx.from("support_tickets").where("subject", spec.subject).select("id").first();
                if (exists) {
                    result.skipped[tenant.slug]! += 1;
                    continue;
                }
                await insertTicket(tenantId, spec, state);
                result.created[tenant.slug]! += 1;
            }
        }, Number(tenant.id));
    }

    for (const id of Object.values(features)) {
        await db.connection("postgres_admin").rawQuery(
            `UPDATE support_feature_requests SET votes_count = (
                SELECT count(DISTINCT tenant_id) FROM support_tickets WHERE feature_request_id = ? AND NOT spam
             ) WHERE id = ?`,
            [id, id],
        );
    }
    result.attachments = state.attachments;
    return result;
}
