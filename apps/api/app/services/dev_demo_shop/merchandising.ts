import { DateTime } from "luxon";

import Collection from "#models/collection";
import CollectionProduct from "#models/collection_product";
import CollectionTranslation from "#models/collection_translation";
import Deal from "#models/deal";
import { normalizeRules } from "#services/merchandising/collection_rules";
import { percentOffPrice } from "#services/merchandising/deal_rules";
import { currentTrx } from "#services/tenant_context";

/**
 * **LOCAL DEVELOPMENT ONLY.** Curated deals + collections for a demo shop (`dev:demo-merchandising`),
 * so the bazaar's deals rail, `/deals`, deal PDPs and collection pages can be looked at with real
 * data: capped deals at different sold levels (one nearly sold out), an uncapped one, one scheduled
 * for tomorrow, per-order limits, and three collections (one hand-picked, two rules, two on the home).
 * Runs inside a tenant context (`forEachTenant`). Re-running replaces what it made before.
 */

/** Slugs of the demo collections (replaced on every run). */
export const DEMO_COLLECTION_SLUGS = ["editors-picks", "under-5m", "big-discounts"] as const;

/** A shop's own themed collections: products of some categories (by their Persian names), narrowed by rules. */
interface ThemedCollection {
    slug: string;
    fa: { title: string; description: string };
    en: { title: string; description: string };
    categories: string[];
    rules?: Record<string, unknown>;
    home?: boolean;
}

const THEMED: Record<string, ThemedCollection[]> = {
    avan: [
        themed(
            "winter-wardrobe",
            "کمد زمستانی",
            "پالتو، بافت و بوت برای روزهای سرد.",
            "Winter wardrobe",
            ["پالتو زنانه", "ژاکت و پلیور مردانه", "کاپشن مردانه", "نیم بوت مردانه"],
            true,
        ),
        themed(
            "office-style",
            "استایل محل کار",
            "پیراهن، شومیز و کفش رسمی برای هر روز کاری.",
            "Office style",
            ["شومیز زنانه", "پیراهن مردانه", "کفش رسمی مردانه"],
            true,
        ),
        themed("everyday-basics", "ساده‌های همیشگی", "تی‌شرت، جین و کتانی که با همه چیز جور می‌شوند.", "Everyday basics", [
            "تی شرت زنانه",
            "تی شرت مردانه",
            "شلوار جین مردانه",
            "کفش روزمره مردانه",
        ]),
        themed("finishing-touch", "جزئیاتی که کاملش می‌کند", "کیف، ساعت و عینک.", "The finishing touch", ["کیف", "اکسسوری"]),
    ],
    rozha: [
        themed(
            "morning-routine",
            "روتین صبح",
            "شوینده، تونر، آبرسان و ضدآفتاب، به ترتیب.",
            "Morning routine",
            ["مراقبت پوست"],
            true,
        ),
        themed("evening-look", "آرایش مهمانی", "رژ لب، سایه و ریمل برای شب‌های خاص.", "Evening look", ["آرایش"], true),
        themed("signature-scent", "عطر امضای شما", "عطرهای زنانه و مردانه و بادی اسپلش.", "Your signature scent", ["عطر"]),
        themed("hair-spa", "اسپای خانگی", "مراقبت مو و بدن با چیزهای ساده.", "Home spa", ["مو و بدن"]),
    ],
    khaneno: [
        themed(
            "cosy-corner",
            "یک گوشهٔ دنج",
            "چراغ، شمع، پتو و شال مبل.",
            "A cosy corner",
            ["روشنایی", "شمع", "پتو", "شال مبل و تخت"],
            true,
        ),
        themed("new-kitchen", "آشپزخانهٔ تازه", "قابلمه، ابزار و ظرف‌هایی برای شروع.", "A fresh kitchen", ["پخت‌وپز"], true),
        themed("guest-table", "میز مهمانی", "لیوان، کاسه و قاشق و چنگال.", "The guest table", ["سرو و پذیرایی"]),
        themed("home-gifts", "هدیهٔ خانهٔ نو", "گلدان، ساعت و قاب عکس.", "Housewarming gifts", [
            "گل و گلدان",
            "ساعت رومیزی",
            "قاب عکس",
        ]),
    ],
    banooch: [
        themed("good-morning", "صبحانهٔ کامل", "عسل، ارده، مربا و چای.", "A full breakfast", ["صبحانه", "چای سیاه"], true),
        themed(
            "guests-coming",
            "مهمان داریم",
            "آجیل، گز و شکلات برای پذیرایی.",
            "Guests are coming",
            ["آجیل و خشکبار", "گز، سوهان و پولکی"],
            true,
        ),
        themed("coffee-lovers", "برای عاشقان قهوه", "دانه و پودر، از ملایم تا تلخ.", "For coffee lovers", ["قهوه"]),
        themed("sweet-gifts", "هدیه‌های شیرین", "شکلات و شیرینی برای هدیه.", "Sweet gifts", ["شکلات و شیرینی"]),
    ],
    zarnab: [
        themed(
            "everyday-gold",
            "طلای هر روز",
            "گوشواره و گردنبند ظریف برای هر روز.",
            "Everyday gold",
            ["گوشواره طلا زنانه", "گردنبند طلا زنانه", "زنجیر طلا زنانه"],
            true,
        ),
        themed(
            "proposal",
            "برای یک بله",
            "انگشترهایی برای لحظه‌ای که فراموش نمی‌شود.",
            "For the big yes",
            ["انگشتر طلا زنانه"],
            true,
        ),
        themed("silver-love", "نقره‌های خاص", "نقره با قیمت هدیه.", "Special silver", ["نقرهٔ زنانه"]),
        themed("complete-sets", "ست کامل", "سرویس و نیم‌ست طلا و نقره.", "Complete sets", ["سرویس طلا زنانه", "سرویس نقره زنانه"]),
    ],
    honarkade: [
        themed(
            "persian-table",
            "سفرهٔ ایرانی",
            "سفال، مس و رومیزی.",
            "The Persian table",
            ["ظروف سنتی", "محصولات مسی", "رومیزی، رانر و زیربشقابی سنتی"],
            true,
        ),
        themed(
            "isfahan",
            "یادگار اصفهان",
            "میناکاری، خاتم و فیروزه‌کوبی.",
            "From Isfahan",
            ["میناکاری", "خاتم کاری", "فیروزه کوبی"],
            true,
        ),
        themed("warm-floors", "گرمای بافته", "گلیم، گبه و کوسن.", "Woven warmth", ["بافته‌ها"]),
        themed("handmade-gifts", "هدیهٔ دست‌ساز", "کارهای کوچک با امضای هنرمند.", "Handmade gifts", [
            "دکور دست‌ساز",
            "سفال، سرامیک و چینی",
        ]),
    ],
    hamechiz: [
        themed("gift-ideas", "ایدهٔ هدیه", "هدیه‌هایی که یادشان می‌ماند.", "Gift ideas", ["هدیه"], true),
        themed(
            "work-anywhere",
            "کار از هر جا",
            "هدفون، پاوربانک، دفتر و ماگ.",
            "Work from anywhere",
            ["هدفون، هدست و هندزفری", "پاوربانک (شارژر همراه)", "دفتر", "ماگ"],
            true,
        ),
        themed("weekend-trip", "سفر آخر هفته", "کوله، چراغ‌قوه و وسایل کمپ.", "Weekend trip", ["سفر"]),
        themed("game-night", "شب بازی", "بردگیم و پازل برای دورهمی.", "Game night", ["بازی فکری", "پازل"]),
    ],
};

function themed(
    slug: string,
    title: string,
    description: string,
    titleEn: string,
    categories: string[],
    home = false,
): ThemedCollection {
    return { slug, fa: { title, description }, en: { title: titleEn, description: titleEn }, categories, home };
}

/** Ids of the shop's categories with these Persian names, each with everything below it. */
async function categoryTreeIds(names: string[]): Promise<number[]> {
    const { rows } = (await currentTrx().rawQuery(
        `WITH RECURSIVE tree AS (
             SELECT c.id FROM product_categories c JOIN product_category_translations t ON t.category_id = c.id AND t.locale = 'fa'
              WHERE t.name = ANY(?)
             UNION SELECT c.id FROM product_categories c JOIN tree ON c.parent_id = tree.id)
         SELECT id FROM tree`,
        [names],
    )) as { rows: { id: string }[] };
    return rows.map((row) => Number(row.id));
}

interface DealPlan {
    percent: number;
    cap: number | null;
    sold: number;
    limit: number | null;
    /** Days after the next Tehran midnight the deal ends (0 = tonight). */
    endsInDays: number;
    scheduled?: boolean;
}

const PLAN: DealPlan[] = [
    { percent: 25, cap: 50, sold: 36, limit: 2, endsInDays: 0 },
    { percent: 30, cap: 20, sold: 19, limit: 1, endsInDays: 0 },
    { percent: 15, cap: null, sold: 0, limit: 3, endsInDays: 1 },
    { percent: 20, cap: 100, sold: 12, limit: null, endsInDays: 0 },
    { percent: 35, cap: 30, sold: 8, limit: 2, endsInDays: 2 },
    { percent: 12, cap: null, sold: 0, limit: null, endsInDays: 0 },
    { percent: 22, cap: 10, sold: 4, limit: 1, endsInDays: 1 },
    { percent: 18, cap: 60, sold: 27, limit: 2, endsInDays: 0 },
    { percent: 40, cap: 40, sold: 0, limit: 1, endsInDays: 0, scheduled: true },
];

interface CollectionPlan {
    slug: string;
    type: "manual" | "rule";
    showOnHome: boolean;
    imageMediaId: number | null;
    fa: { title: string; description: string };
    en: { title: string; description: string };
    rules: Record<string, unknown>;
    items: number[];
}

export interface DemoMerchandisingResult {
    deals: number;
    collections: number;
}

/** The next midnight in Tehran (UTC+03:30), as UTC. */
function nextTehranMidnight(now: DateTime): DateTime {
    return now.setZone("Asia/Tehran").plus({ days: 1 }).startOf("day").toUTC();
}

/** Published, in-stock simple products with a regular price, best reviewed first, spread over root categories. */
async function pickProducts(count: number): Promise<{ id: number; regular: number; mediaId: number | null }[]> {
    const rows = (await currentTrx().rawQuery(
        `SELECT p.id, p.regular_price,
                (SELECT pi.media_id FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.position LIMIT 1) AS media_id,
                (SELECT MIN(c.id) FROM product_category_links l JOIN product_categories c ON c.id = l.category_id AND c.parent_id IS NULL WHERE l.product_id = p.id) AS root,
                (SELECT COUNT(*) FROM product_reviews r WHERE r.product_id = p.id) AS reviews
           FROM products p
          WHERE p.status = 'publish' AND p.deleted_at IS NULL AND p.type = 'simple'
            AND p.regular_price > 300000 AND p.sale_price IS NULL
            AND p.stock_status = 'instock'
          ORDER BY reviews DESC, p.id
          LIMIT 200`,
    )) as { rows: { id: string; regular_price: string; media_id: string | null; root: string | null }[] };
    const byRoot = new Map<string, typeof rows.rows>();
    for (const row of rows.rows) byRoot.set(row.root ?? "-", [...(byRoot.get(row.root ?? "-") ?? []), row]);
    const picked: typeof rows.rows = [];
    while (picked.length < count && [...byRoot.values()].some((list) => list.length > 0)) {
        for (const list of byRoot.values()) {
            const next = list.shift();
            if (next && picked.length < count) picked.push(next);
        }
    }
    return picked.map((row) => ({
        id: Number(row.id),
        regular: Number(row.regular_price),
        mediaId: row.media_id === null ? null : Number(row.media_id),
    }));
}

export async function seedDemoMerchandising(
    shop: { slug: string; name: { fa: string; en: string } },
    now: DateTime = DateTime.utc(),
): Promise<DemoMerchandisingResult> {
    await Deal.query().delete();
    await Collection.query()
        .whereIn("slug", [...DEMO_COLLECTION_SLUGS, ...(THEMED[shop.slug] ?? []).map((plan) => plan.slug)])
        .delete();

    const products = await pickProducts(PLAN.length + 8);
    const midnight = nextTehranMidnight(now);
    let deals = 0;
    for (const [index, plan] of PLAN.entries()) {
        const product = products[index];
        if (!product) break;
        const price = percentOffPrice(product.regular, plan.percent);
        if (price === null) continue;
        const startsAt = plan.scheduled ? midnight : now.minus({ hours: 2 });
        const endsAt = plan.scheduled ? midnight.plus({ days: 1 }) : midnight.plus({ days: plan.endsInDays });
        await Deal.create({
            productId: product.id,
            variationId: null,
            dealPrice: price,
            startsAt,
            endsAt,
            quantityCap: plan.cap,
            quantitySold: plan.sold,
            perOrderLimit: plan.limit,
            isActive: true,
            position: index,
        });
        deals += 1;
    }

    const picks = products.slice(0, 10);
    const collections: CollectionPlan[] = [
        {
            slug: "editors-picks",
            type: "manual" as const,
            showOnHome: true,
            imageMediaId: picks[0]?.mediaId ?? null,
            fa: { title: `منتخب ${shop.name.fa}`, description: `کالاهایی که تیم ${shop.name.fa} این هفته پیشنهاد می‌کند.` },
            en: { title: `${shop.name.en} picks`, description: `What the ${shop.name.en} team recommends this week.` },
            rules: {},
            items: picks.map((p) => p.id),
        },
        {
            slug: "under-5m",
            type: "rule" as const,
            showOnHome: !THEMED[shop.slug],
            imageMediaId: null,
            fa: { title: "زیر ۵ میلیون تومان", description: "کالاهای موجود با قیمت کمتر از ۵ میلیون تومان." },
            en: { title: "Under 5M toman", description: "In-stock products under 5 million toman." },
            rules: { max_price: 50_000_000, in_stock: true, sort: "popularity", limit: 24 },
            items: [],
        },
        {
            slug: "big-discounts",
            type: "rule" as const,
            showOnHome: false,
            imageMediaId: null,
            fa: { title: "تخفیف‌های بیش از ۲۰٪", description: "پیشنهادها و حراج‌هایی با دست‌کم ۲۰٪ تخفیف." },
            en: { title: "Over 20% off", description: "Deals and sales at 20% off or more." },
            rules: { min_discount: 20, on_sale: true, sort: "discount", limit: 48 },
            items: [],
        },
    ];
    for (const plan of THEMED[shop.slug] ?? []) {
        const categoryIds = await categoryTreeIds(plan.categories);
        if (categoryIds.length === 0) continue;
        const cover = (await currentTrx()
            .from("product_category_links as l")
            .join("product_images as i", "i.product_id", "l.product_id")
            .whereIn("l.category_id", categoryIds)
            .orderBy("i.position")
            .orderBy("l.product_id", "desc")
            .select("i.media_id")
            .first()) as { media_id: string } | undefined;
        collections.push({
            slug: plan.slug,
            type: "rule",
            showOnHome: plan.home ?? false,
            imageMediaId: cover ? Number(cover.media_id) : null,
            fa: plan.fa,
            en: plan.en,
            rules: { category_ids: categoryIds, in_stock: true, sort: "popularity", limit: 48, ...plan.rules },
            items: [],
        });
    }
    for (const [position, plan] of collections.entries()) {
        const collection = await Collection.create({
            slug: plan.slug,
            type: plan.type,
            rules: normalizeRules(plan.rules),
            imageMediaId: plan.imageMediaId,
            isPublic: true,
            showOnHome: plan.showOnHome,
            position,
        });
        for (const locale of ["fa", "en"] as const) {
            await CollectionTranslation.create({ collectionId: collection.id, locale, ...plan[locale] });
        }
        for (const [itemPosition, productId] of plan.items.entries()) {
            await CollectionProduct.create({ collectionId: collection.id, productId, position: itemPosition });
        }
    }
    return { deals, collections: collections.length };
}
