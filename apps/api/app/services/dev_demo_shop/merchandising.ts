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
            AND p.regular_price > 1000000 AND p.sale_price IS NULL
            AND EXISTS (SELECT 1 FROM inventory_items i WHERE i.product_id = p.id AND i.stock_status = 'instock')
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

export async function seedDemoMerchandising(now: DateTime = DateTime.utc()): Promise<DemoMerchandisingResult> {
    await Deal.query().delete();
    await Collection.query()
        .whereIn("slug", [...DEMO_COLLECTION_SLUGS])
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
    const collections = [
        {
            slug: "editors-picks",
            type: "manual" as const,
            showOnHome: true,
            imageMediaId: picks[0]?.mediaId ?? null,
            fa: { title: "منتخب ولتا", description: "کالاهایی که تیم ولتا این هفته پیشنهاد می‌کند." },
            en: { title: "Volta picks", description: "What the Volta team recommends this week." },
            rules: {},
            items: picks.map((p) => p.id),
        },
        {
            slug: "under-5m",
            type: "rule" as const,
            showOnHome: true,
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
