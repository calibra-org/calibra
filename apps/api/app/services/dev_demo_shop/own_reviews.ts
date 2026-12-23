import { createHash } from "node:crypto";

import type { CrawledProduct, CrawlResult } from "#services/dev_demo_shop/crawler";
import { COMMON_LINES, REVIEW_BANK, type ReviewTopic } from "#services/dev_demo_shop/review_bank";
import type { SourceReview } from "#services/dev_demo_shop/types";

/**
 * Reviews of our own for a sample shop, in place of the source's (real people wrote those). Built from
 * {@link REVIEW_BANK} by the kind of product; the same product always gets the same ones. Mostly short,
 * two thirds five stars, with the odd complaint. None is marked as a verified purchase: nobody bought it.
 */

/** The first pattern a root category's code or menu group matches names what its reviews talk about. */
const TOPICS: Array<[pattern: RegExp, topic: ReviewTopic]> = [
    [/shoes|boots/, "shoes"],
    [/bag-and-backpack|umbrella|flashlight|camping/, "travel"],
    [/wallets|bags/, "bags"],
    [/eyewear|watches|belts|key-holder/, "accessory"],
    [/women-|men-/, "clothes"],
    [/skin-serum|moisturizing|sunscreen|cleanser|toner|eye-cream|lip-cream/, "skincare"],
    [/makeup-brush|mirrors|^brush$/, "tool"],
    [/lip-stick|foundation|blush|mascara|eyeshadow|liner|nail/, "makeup"],
    [/perfume|splash/, "perfume"],
    [/hair|lotion|soap/, "hairbody"],
    [/lamp|^light$/, "lighting"],
    [/cooking|kettl|teapot|scale/, "cookware"],
    [/mug|bowl|spoon/, "tableware"],
    [/towel|blanket|pillow|shawl/, "textile"],
    [/chocolat|cookies|biscuits|gaz/, "sweets"],
    [/honey|halva|jam/, "breakfast"],
    [/coffee/, "coffee"],
    [/tea/, "tea"],
    [/spices/, "spice"],
    [/pistachio|almond|walnut|cashew|nuts|raisins/, "nuts"],
    [/headphone|speaker|power-bank|smart-watch|camera/, "gadget"],
    [/game|puzzle|notebook|pencil|doll|musical/, "fun"],
    [/rural|clay|enamels|copper|turquoise|inlay|woodturning|mat-weaving|knitwear|traditional|tableau/, "handicraft"],
];

/** What a root's products are reviewed as; the shop's department decides for whole-shop topics. */
export function reviewTopic(root: string, department: string): ReviewTopic {
    if (department === "gold-silver") return "jewellery";
    if (department === "handicraft") return "handicraft";
    if (root.startsWith("smart-watch")) return "gadget";
    return TOPICS.find(([pattern]) => pattern.test(root))?.[1] ?? "decor";
}

/** A repeatable random source for one product. */
function randomFor(key: string): () => number {
    let state = createHash("sha256").update(key).digest().readUInt32LE(0);
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

function ratingFor(roll: number): number {
    if (roll < 0.62) return 5;
    if (roll < 0.85) return 4;
    if (roll < 0.94) return 3;
    if (roll < 0.97) return 2;
    return 1;
}

const DAY = 86_400_000;

/** One product's reviews: 3 to 16, none repeating another's lines about the product. */
export function ownReviews(productId: number, topic: ReviewTopic, now: Date): SourceReview[] {
    const random = randomFor(`reviews:${productId}`);
    const lines = REVIEW_BANK[topic];
    const pools = {
        good: { own: [...lines.good], common: [...COMMON_LINES.good] },
        mixed: { own: [...lines.mixed], common: [...COMMON_LINES.mixed] },
        bad: { own: [...lines.bad], common: [...COMMON_LINES.bad] },
    };
    const take = (pool: string[]): string | undefined => pool.splice(Math.floor(random() * pool.length), 1)[0];
    const count = 3 + Math.floor(random() ** 1.6 * 14);
    const reviews: SourceReview[] = [];
    for (let index = 0; index < count; index += 1) {
        const rating = ratingFor(random());
        const mood = rating >= 4 ? "good" : rating === 3 ? "mixed" : "bad";
        const own = random() < 0.8 ? take(pools[mood].own) : undefined;
        const parts = [own];
        if (own === undefined || random() < 0.4) parts.push(take(pools[mood].common));
        if (own !== undefined && rating === 5 && random() < 0.25) parts.push(take(pools.good.own));
        const body = parts.filter((part) => part !== undefined).join(" ");
        if (!body) continue;
        const likes = Math.floor(random() ** 3 * 24);
        reviews.push({
            id: productId * 100 + index,
            rating,
            title: null,
            body,
            pros: [],
            cons: [],
            likes,
            dislikes: Math.floor(random() ** 3 * (rating >= 4 ? 3 : 8)),
            isBuyer: false,
            recommended: rating >= 4 ? true : rating <= 2 ? false : null,
            createdAt: new Date(now.getTime() - Math.floor(2 * DAY + random() * 240 * DAY)),
            purchasedVariant: null,
            imageUrls: [],
        });
    }
    return reviews;
}

/** The crawl with every review and question replaced by {@link ownReviews}. */
export function withOwnReviews(crawl: CrawlResult, department: string, now = new Date()): CrawlResult {
    return {
        ...crawl,
        products: crawl.products.map((item): CrawledProduct => ({
            ...item,
            reviews: ownReviews(item.product.id, reviewTopic(item.root, department), now),
            questions: [],
        })),
    };
}
