import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import { CacheInvalidation } from "#services/cache_invalidation";
import { recountPostComments } from "#services/posts/post_comments";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * **LOCAL DEVELOPMENT ONLY** (plus staging's Volta, through `dev:demo-posts`). Realistic Persian
 * comments under Volta's demo posts: questions, experiences and disagreements a real reader leaves,
 * some answered by another reader or by the shop («پاسخ فروشگاه»), a few still waiting for a
 * moderator, with likes and dislikes as real vote rows by the shop's demo customers (the counters are
 * recomputed from the rows, never copied). Keyed by post slug, so a post the content no longer has
 * is skipped; a post that already has comments keeps them unless `replace`.
 */

interface DemoReply {
    /** The shop answers (needs a staff member); otherwise a reader. */
    shop?: boolean;
    name?: string;
    body: string;
    hours: number;
    likes?: number;
}

interface DemoThread {
    name: string;
    body: string;
    /** Days after the post went live. */
    days: number;
    likes?: number;
    dislikes?: number;
    status?: "pending" | "approved";
    replies?: DemoReply[];
}

/** The threads per demo post slug (the slugs `posts_content/volta.ts` publishes). */
export const DEMO_POST_COMMENTS: Readonly<Record<string, readonly DemoThread[]>> = {
    "phone-buying-guide-1405": [
        {
            name: "مهدی رضایی",
            body: "ممنون از مقایسه. من بین A56 و ردمی نوت ۱۵ پرو مونده بودم و بخش آپدیت نرم‌افزاری تصمیمم رو راحت کرد. فقط کاش دربارهٔ کیفیت دوربین در شب هم بیشتر نوشته بودید.",
            days: 1,
            likes: 14,
            dislikes: 1,
            replies: [
                {
                    shop: true,
                    body: "سلام مهدی جان، ممنون از نظرت. نمونه‌عکس‌های شب هر دو گوشی رو این هفته به همین مطلب اضافه می‌کنیم. اگر عجله داری، در فروشگاه حضوری هم می‌تونی هر دو رو امتحان کنی.",
                    hours: 5,
                    likes: 6,
                },
            ],
        },
        {
            name: "نرگس محمدی",
            body: "پوکو X7 پرو رو سه ماهه دارم. برای بازی عالیه ولی گرم می‌شه، مخصوصاً موقع شارژ. اگر بازی نمی‌کنید سراغ گلکسی برید.",
            days: 3,
            likes: 9,
            dislikes: 2,
            replies: [
                {
                    name: "امیر حسینی",
                    body: "منم همین تجربه رو داشتم. با خاموش کردن شارژ سریع موقع بازی خیلی بهتر شد.",
                    hours: 20,
                    likes: 3,
                },
            ],
        },
        {
            name: "سعید کریمی",
            body: "برای پدرم که فقط واتساپ و تماس تصویری می‌خواد کدوم رو پیشنهاد می‌دید؟ بودجه‌مون کمتر از این سه تاست.",
            days: 6,
            likes: 2,
            replies: [
                {
                    shop: true,
                    body: "سلام، برای این کاربری گلکسی A26 یا ردمی ۱۴C کاملاً کافیه؛ صفحهٔ بزرگ و باتری خوب دارن. همکاران ما در پشتیبانی هم با کمال میل راهنمایی‌تون می‌کنن.",
                    hours: 3,
                    likes: 4,
                },
            ],
        },
        { name: "پریسا", body: "نسخهٔ ۲۵۶ گیگ A56 کی موجود می‌شه؟", days: 9, status: "pending" },
    ],
    "iphone-17-pro-max-vs-galaxy-s26-ultra": [
        {
            name: "علی نوروزی",
            body: "مقایسهٔ منصفانه‌ای بود. ولی به نظرم قلم S Pen رو دست‌کم گرفتید؛ برای کسی که یادداشت دستی برمی‌داره همین یک قابلیت تعیین‌کننده‌ست.",
            days: 1,
            likes: 21,
            dislikes: 4,
            replies: [
                {
                    name: "زهرا احمدی",
                    body: "موافقم. من به خاطر قلم از آیفون اومدم سمت سامسونگ و پشیمون نیستم.",
                    hours: 6,
                    likes: 8,
                },
                {
                    name: "حمید صادقی",
                    body: "در عوض ثبات ویدیوی آیفون هنوز یک سر و گردن بالاتره. بستگی داره برای چی بخواید.",
                    hours: 9,
                    likes: 11,
                },
            ],
        },
        {
            name: "مریم جعفری",
            body: "فرق شارژ ۴۵ وات و ۴۰ وات در عمل محسوسه؟ یا فقط روی کاغذه؟",
            days: 2,
            likes: 5,
            replies: [
                {
                    shop: true,
                    body: "سلام مریم عزیز، در تست‌های ما فاصلهٔ ۰ تا ۵۰ درصد تقریباً یکسان بود و تفاوت بیشتر در ۲۰ درصد پایانیه. یعنی در استفادهٔ روزمره تفاوت محسوسی نمی‌بینید.",
                    hours: 4,
                    likes: 9,
                },
            ],
        },
        {
            name: "کاوه",
            body: "نسخهٔ ریجستر شده‌ست دیگه؟ گارانتی چند ماهه؟",
            days: 4,
            likes: 3,
            replies: [
                {
                    shop: true,
                    body: "بله، همهٔ گوشی‌های ولتا ریجستر شده و با گارانتی ۱۸ ماههٔ شرکتی عرضه می‌شن. جزئیات گارانتی روی صفحهٔ هر محصول هم نوشته شده.",
                    hours: 2,
                    likes: 5,
                },
            ],
        },
        {
            name: "رضا موسوی",
            body: "این مطلب خیلی طرفدار سامسونگ بود. دوربین تله‌فوتو آیفون امسال واقعاً بهتر شده.",
            days: 7,
            likes: 4,
            dislikes: 7,
        },
    ],
    "phone-battery-tips": [
        {
            name: "فاطمه رحیمی",
            body: "محدود کردن شارژ به ۸۰ درصد رو از ماه پیش روشن کردم. سلامت باتری هنوز ۱۰۰ درصده و حس می‌کنم گوشی کمتر داغ می‌شه.",
            days: 2,
            likes: 12,
            replies: [
                { name: "بهزاد", body: "این گزینه روی شیائومی هم هست؟ پیداش نکردم.", hours: 10, likes: 1 },
                {
                    shop: true,
                    body: "سلام، در شیائومی با HyperOS از مسیر تنظیمات ← باتری ← محافظت از باتری فعال می‌شه. در بعضی مدل‌ها اسمش «شارژ بهینه» است.",
                    hours: 14,
                    likes: 6,
                },
            ],
        },
        {
            name: "نیما فرهادی",
            body: "یک نکته هم اضافه کنم: ویجت‌های زیاد روی صفحهٔ اصلی هم باتری رو می‌خورن. من نصفشون رو برداشتم و فرقش معلوم بود.",
            days: 4,
            likes: 8,
            dislikes: 1,
        },
        {
            name: "سارا",
            body: "یعنی شارژ کردن گوشی در طول شب ضرر داره یا نه؟ هر کسی یک چیزی می‌گه.",
            days: 5,
            likes: 6,
            replies: [
                {
                    shop: true,
                    body: "گوشی‌های امروزی بعد از پر شدن، شارژ رو قطع می‌کنن و آسیب جدی نمی‌بینن. اگر گزینهٔ شارژ بهینه یا محدودیت ۸۰ درصد رو روشن کنید، شارژ شبانه کاملاً بی‌خطره.",
                    hours: 7,
                    likes: 10,
                },
            ],
        },
    ],
    "how-to-choose-a-charger": [
        {
            name: "محسن قاسمی",
            body: "بالاخره فهمیدم PPS چیه! شارژر ۲۵ وات سامسونگ رو با یک شارژر ۶۵ وات معمولی عوض کرده بودم و سوپرفست نمی‌گرفت. دلیلش همین بود.",
            days: 1,
            likes: 17,
            replies: [
                {
                    name: "الهام",
                    body: "دقیقاً همین مشکل رو داشتم. حالا یک شارژر GaN با PPS گرفتم که لپ‌تاپ رو هم شارژ می‌کنه.",
                    hours: 12,
                    likes: 4,
                },
            ],
        },
        {
            name: "یاسر",
            body: "کابل هم مهمه یا فقط شارژر؟ کابل‌های ارزون کار رو خراب می‌کنن؟",
            days: 3,
            likes: 7,
            replies: [
                {
                    shop: true,
                    body: "بله کابل هم مهمه. برای توان بالای ۶۰ وات کابلی بخرید که تراشهٔ E-Marker داشته باشه (معمولاً روی بسته‌اش نوشته ۱۰۰ یا ۲۴۰ وات). کابل ضعیف توان رو محدود می‌کنه.",
                    hours: 5,
                    likes: 8,
                },
            ],
        },
        { name: "آرش", body: "شارژر انکر ۶۷ وات رو برای آیفون ۱۶ بخرم زیاده؟", days: 8, status: "pending" },
    ],
    "best-wireless-sport-headphones": [
        {
            name: "شیما",
            body: "من موقع دویدن ایرپاد پرو ۳ رو امتحان کردم و جا نمی‌موند. با سری‌های سایز کوچک‌تر حل شد؛ کاش این نکته رو هم می‌گفتید.",
            days: 2,
            likes: 10,
            replies: [
                {
                    shop: true,
                    body: "نکتهٔ خوبی بود، ممنون شیما جان. توی جعبه سه سایز سری هست و تست تطبیق گوش در تنظیمات آیفون هم کمک می‌کنه. به متن اضافه‌اش می‌کنیم.",
                    hours: 8,
                    likes: 3,
                },
            ],
        },
        {
            name: "پویا",
            body: "برای شنا هم چیزی معرفی می‌کنید؟ IPX4 که به درد آب نمی‌خوره.",
            days: 5,
            likes: 4,
        },
    ],
    "new-laptop-setup": [
        {
            name: "حسین طاهری",
            body: "مرحلهٔ درایورها رو دقیقاً همین‌طوری انجام دادم و همه‌چیز درست شد. فقط اینکه ویندوز با فلش ۸ گیگ نصب نمی‌شد و فلش ۱۶ گرفتم.",
            days: 3,
            likes: 6,
        },
        {
            name: "مینا",
            body: "لینوکس هم روی این لپ‌تاپ‌ها مشکلی نداره؟ وای‌فای کار می‌کنه؟",
            days: 6,
            likes: 3,
            replies: [
                {
                    name: "کامران",
                    body: "روی ایسوس ویووبوک من اوبونتو ۲۴.۰۴ بدون هیچ دردسری بالا اومد. وای‌فای و صدا هر دو اوکی بودن.",
                    hours: 16,
                    likes: 5,
                },
            ],
        },
    ],
    "ps5-slim-buying-guide": [
        {
            name: "امید",
            body: "نسخهٔ دیجیتال یا دیسک‌خور؟ با قیمت بازی‌ها در ایران به نظرم دیسک‌خور منطقی‌تره چون می‌شه بازی دست دوم خرید و فروخت.",
            days: 1,
            likes: 19,
            dislikes: 2,
            replies: [
                {
                    name: "سینا",
                    body: "دقیقاً. من نصف بازی‌هام رو بعد از تموم کردن فروختم.",
                    hours: 3,
                    likes: 6,
                },
            ],
        },
        {
            name: "رامین",
            body: "منطقهٔ کنسول مهمه؟ اکانت ترکیه رو روی نسخهٔ اروپا می‌شه استفاده کرد؟",
            days: 2,
            likes: 8,
            replies: [
                {
                    shop: true,
                    body: "سلام، پلی‌استیشن ۵ قفل منطقه‌ای برای بازی‌ها نداره و هر اکانتی روی هر نسخه‌ای کار می‌کنه. فقط آداپتور برق نسخهٔ اروپا با پریز ایران سازگاره.",
                    hours: 6,
                    likes: 12,
                },
            ],
        },
        { name: "علیرضا", body: "دسته‌ی دوم رو هم با تخفیف می‌دید؟", days: 4, likes: 1 },
    ],
    "yalda-gift-ideas": [
        {
            name: "نازنین",
            body: "اسپیکر JBL رو برای مادرم گرفتم و خیلی دوستش داشت. بسته‌بندی کادویی هم خیلی شیک بود.",
            days: 2,
            likes: 7,
            replies: [{ shop: true, body: "خوشحالیم که پسندیدن! یلدای خوبی داشته باشید.", hours: 4, likes: 2 }],
        },
    ],
    "powerbank-10000-vs-20000": [
        {
            name: "بابک",
            body: "برای سفر هوایی ۲۰ هزار رو بردم و مشکلی نبود. فقط باید توی کیف دستی باشه، نه چمدون.",
            days: 2,
            likes: 13,
            replies: [
                {
                    name: "لیلا",
                    body: "۲۵ هزار هم مجازه؟ شنیدم بالای ۱۰۰ وات‌ساعت قبول نمی‌کنن.",
                    hours: 7,
                    likes: 2,
                },
                {
                    shop: true,
                    body: "پاوربانک ۲۵ هزار میلی‌آمپر حدود ۹۲ وات‌ساعته و زیر سقف ۱۰۰ وات‌ساعت است، پس در کیف دستی مجازه. ظرفیت به وات‌ساعت معمولاً پشت دستگاه نوشته شده.",
                    hours: 10,
                    likes: 7,
                },
            ],
        },
        {
            name: "ترانه",
            body: "وزن ۲۰ هزاری برای همراه داشتن روزانه زیاد نیست؟",
            days: 5,
            likes: 4,
        },
    ],
    "same-day-delivery-tehran": [
        {
            name: "مجید",
            body: "دیروز ساعت ۱۱ سفارش دادم و ساعت ۵ رسید. واقعاً عالی بود.",
            days: 1,
            likes: 9,
            replies: [{ shop: true, body: "ممنون از اعتمادتون مجید عزیز.", hours: 2, likes: 1 }],
        },
        {
            name: "آزاده",
            body: "برای کرج هم برنامه دارید؟",
            days: 2,
            likes: 15,
            replies: [
                {
                    shop: true,
                    body: "سلام آزاده جان، کرج و شهرهای اطراف تهران در برنامهٔ ماه‌های آینده‌ست. خبرش رو همین‌جا و در صفحهٔ اخبار فروشگاه اعلام می‌کنیم.",
                    hours: 5,
                    likes: 6,
                },
            ],
        },
    ],
    "phone-backup-before-selling": [
        {
            name: "شهرام",
            body: "پیام‌های واتساپ رو یادم رفت جدا پشتیبان بگیرم و همه رفت. ای کاش این مطلب رو زودتر خونده بودم.",
            days: 3,
            likes: 11,
        },
    ],
};

export interface DemoCommentsResult {
    posts: number;
    comments: number;
    votes: number;
}

/** Comments, replies and votes for the shop's demo posts (inside a tenant context). */
export async function seedDemoPostComments(options: { replace?: boolean } = {}): Promise<DemoCommentsResult> {
    const trx = currentTrx();
    const tenantId = Number(currentTenantId());
    const slugs = Object.keys(DEMO_POST_COMMENTS);
    const posts = (await trx
        .from("shop_posts as p")
        .where("p.tenant_id", tenantId)
        .whereIn("p.slug", slugs)
        .whereNotNull("p.published_version_id")
        .whereNull("p.deleted_at")
        .select("p.id", "p.slug", "p.published_at")) as Array<{ id: number | string; slug: string; published_at: Date | null }>;
    if (options.replace && posts.length > 0) {
        await trx
            .from("shop_post_comments")
            .whereIn(
                "post_id",
                posts.map((post) => Number(post.id)),
            )
            .delete();
    }

    const shopAuthor = (await trx
        .from("users")
        .where("tenant_id", tenantId)
        .whereIn("role", [...MEMBER_ROLES])
        .whereNull("deleted_at")
        .orderBy("id")
        .select("id")
        .first()) as { id: number | string } | undefined;
    const voters = (
        (await trx
            .from("customers")
            .where("tenant_id", tenantId)
            .whereNull("deleted_at")
            .orderBy("id")
            .limit(40)
            .select("id")) as Array<{
            id: number | string;
        }>
    ).map((row) => Number(row.id));

    const now = DateTime.utc();
    let comments = 0;
    let votes = 0;
    let voterCursor = 0;
    const touched: number[] = [];

    /** Inserts one comment row and its votes (each voter once, the comment's author never). */
    async function insert(row: Record<string, unknown>, likes: number, dislikes: number, authorCustomer: number | null) {
        const [created] = (await trx.table("shop_post_comments").insert(row).returning("id")) as Array<{ id: number | string }>;
        const id = Number(created!.id);
        comments += 1;
        const pool = voters.filter((voter) => voter !== authorCustomer);
        const wanted = Math.min(likes + dislikes, pool.length);
        const rows = [];
        for (let i = 0; i < wanted; i++) {
            const customerId = pool[(voterCursor + i) % pool.length]!;
            rows.push({ tenant_id: tenantId, comment_id: id, customer_id: customerId, value: i < likes ? 1 : -1 });
        }
        voterCursor += 7;
        if (rows.length > 0) {
            await trx.table("shop_post_comment_votes").insert(rows);
            votes += rows.length;
            const up = rows.filter((vote) => vote.value === 1).length;
            await trx
                .from("shop_post_comments")
                .where("id", id)
                .update({ likes_count: up, dislikes_count: rows.length - up });
        }
        return id;
    }

    for (const post of posts) {
        const postId = Number(post.id);
        if (!options.replace) {
            const existing = await trx.from("shop_post_comments").where("post_id", postId).first();
            if (existing) continue;
        }
        const live = post.published_at ? DateTime.fromJSDate(post.published_at).toUTC() : now.minus({ days: 10 });
        const at = (moment: DateTime) => (moment > now ? now.minus({ minutes: 5 }) : moment).toSQL()!;
        for (const [index, thread] of DEMO_POST_COMMENTS[post.slug]!.entries()) {
            const authorCustomer = voters.length > 0 ? voters[(postId * 3 + index) % voters.length]! : null;
            const created = live.plus({ days: thread.days, hours: 2 + index });
            const rootId = await insert(
                {
                    tenant_id: tenantId,
                    post_id: postId,
                    customer_id: authorCustomer,
                    author_name: thread.name,
                    body: thread.body,
                    status: thread.status ?? "approved",
                    created_at: at(created),
                    updated_at: at(created),
                },
                thread.status === "pending" ? 0 : (thread.likes ?? 0),
                thread.status === "pending" ? 0 : (thread.dislikes ?? 0),
                authorCustomer,
            );
            for (const reply of thread.replies ?? []) {
                if (reply.shop && !shopAuthor) continue;
                const when = at(created.plus({ hours: reply.hours }));
                await insert(
                    {
                        tenant_id: tenantId,
                        post_id: postId,
                        parent_id: rootId,
                        customer_id: null,
                        author_user_id: reply.shop ? Number(shopAuthor!.id) : null,
                        is_shop_reply: reply.shop === true,
                        author_name: reply.shop ? "پشتیبانی فروشگاه" : (reply.name ?? "مهمان"),
                        body: reply.body,
                        status: "approved",
                        created_at: when,
                        updated_at: when,
                    },
                    reply.likes ?? 0,
                    0,
                    null,
                );
            }
        }
        touched.push(postId);
    }

    const all = posts.map((post) => Number(post.id));
    const moved = await recountPostComments(all);
    if (moved.length > 0) await CacheInvalidation.postCommentsChanged(tenantId, moved);
    return { posts: touched.length, comments, votes };
}
