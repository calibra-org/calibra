import { productUrl } from "#services/dev_demo_catalog/digikala";
import { brandUrl, categoryListingUrl, questionsUrl, reviewsUrl } from "#services/dev_demo_shop/source_digikala";
import { normalizedImage, tinyJpeg } from "#tests/helpers/digikala_fixtures";

/**
 * Hand-written stand-ins for the Digikala endpoints `dev:demo-shop` reads — same field names and
 * nesting as the real payloads, invented products, invented people. Two products in one tiny
 * "fixture-phones" category: a two-colour phone (with a duplicate seller offer to collapse, grouped
 * specs, an expert review with an image, a brand with a logo, reviews carrying personal data that
 * must be stripped) and a plain single-variant phone without a brand.
 */
const CDN = "https://dkstatics-public.digikala.com";

export const FIXTURE_CATEGORY = "fixture-phones";
export const PHONE_ID = 9001;
export const BASIC_ID = 9002;
export const REAL_REVIEWER = "مهدی واقعی‌نژاد";

export function brandLogo(): string {
    return `${CDN}/digikala-brands/acme-logo.png?x-oss-process=image/resize,m_lfit,h_300,w_300/quality,q_90`;
}

export function expertImage(): string {
    return `${CDN}/digikala-reviews/acme-design.jpg?x-oss-process=image/resize,m_lfit,h_1200,w_1200/quality,q_85`;
}

function image(hash: string) {
    return { url: [`${CDN}/digikala-products/${hash}.jpg?x-oss-process=image/resize,m_lfit,h_800,w_800/quality,q_90`] };
}

export function listingResponse() {
    const item = (id: number, title: string, count: number) => ({
        type: "product",
        data: {
            id,
            title_fa: title,
            default_variant: { status: "marketable", price: { selling_price: 10_000_000 } },
            rating: { rate: 88, count },
        },
    });
    return {
        status: 200,
        data: {
            widgets: [
                {
                    type: "vertical_product_listing",
                    data: {
                        pager: { current_page: 1, total_pages: 1, total_items: 3 },
                        breadcrumb: [{ title: "خانه" }, { title: "گوشی تست" }],
                        filters: {
                            brands: {
                                title: "برند",
                                type: "checkbox",
                                options: [{ id: 1, code: "acme", title_fa: "اکمی", title_en: "Acme" }],
                            },
                            attribute_77: {
                                title: "حافظه داخلی",
                                type: "checkbox",
                                options: [
                                    { id: 1, title_fa: "128 گیگابایت", title_en: "128-GB" },
                                    { id: 2, title_fa: "256 گیگابایت", title_en: "256-GB" },
                                    { id: 3, title_fa: "512 گیگابایت", title_en: "512-GB" },
                                ],
                            },
                        },
                        widgets: [
                            { type: "banner", data: { id: 1 } },
                            item(PHONE_ID, "گوشی موبایل اکمی مدل X1", 1200),
                            item(BASIC_ID, "گوشی ساده مدل B2", 40),
                            {
                                type: "product",
                                data: {
                                    id: 9003,
                                    title_fa: "ناموجود",
                                    default_variant: { status: "out_of_stock" },
                                    rating: { count: 5000 },
                                },
                            },
                        ],
                    },
                },
            ],
        },
    };
}

function variant(id: number, color: string, hex: string, selling: number, rrp: number) {
    return {
        id,
        status: "marketable",
        themes: [{ value: { title: color, hex_code: hex, nature: "color" }, label: "رنگ", type: "colored" }],
        price: {
            selling_price: selling,
            rrp_price: rrp,
            marketable_stock: 3,
            discount_percent: Math.round((1 - selling / rrp) * 100),
        },
        warranty: { title_fa: "گارانتی ۱۸ ماهه اکمی" },
        seller: { title: "فروشنده واقعی" },
    };
}

export function phoneResponse() {
    return {
        status: 200,
        data: {
            seo: { title: "خرید گوشی اکمی X1", description: "توضیح سئو" },
            product: {
                id: PHONE_ID,
                title_fa: "گوشی موبایل اکمی مدل X1",
                title_en: "Acme X1 Mobile Phone",
                status: "marketable",
                images: { main: image("phone-main"), list: [image("phone-g1"), image("phone-g2")] },
                brand: {
                    code: "acme",
                    title_fa: "اکمی",
                    title_en: "Acme",
                    is_miscellaneous: true,
                    logo: { url: [`${CDN}/digikala-brands/acme-logo.png?x=1`] },
                },
                breadcrumb: [
                    { title: "دیجی‌کالا", url: { uri: "/" } },
                    { title: "گوشی تست", code: FIXTURE_CATEGORY },
                    { title: "گوشی اندرویدی", code: "android-phones" },
                    { title: "گوشی موبایل اکمی مدل X1" },
                ],
                specifications: [
                    {
                        title: "مشخصات کلی",
                        attributes: [
                            { title: "وزن", values: ["170 گرم"] },
                            { title: "ابعاد", values: ["150x70x8 میلی‌متر"] },
                        ],
                    },
                    { title: "حافظه", attributes: [{ title: "حافظه داخلی", values: ["128 گیگابایت "] }] },
                ],
                review: { description: "خلاصه", attributes: [{ title: "اندازه صفحه", values: ["6.1 اینچ"] }] },
                expert_reviews: {
                    description: "معرفی کامل گوشی.\nپاراگراف دوم.",
                    review_sections: [
                        {
                            title: "طراحی",
                            sections: [
                                {
                                    template: "text",
                                    text: '<p>بدنه <b>فلزی</b> <a href="https://evil.example">لینک</a></p><script>alert(1)</script>',
                                },
                                {
                                    template: "image",
                                    image: `${CDN}/digikala-reviews/acme-design.jpg?x-oss-process=image/quality,q_70`,
                                },
                            ],
                        },
                    ],
                },
                colors: [
                    { title: "آبی", hex_code: "#0000FF", images: [] },
                    { title: "مشکی", hex_code: "#000000", images: [] },
                ],
                variants: [
                    variant(70001, "آبی", "#0000FF", 90_000_000, 100_000_000),
                    variant(70002, "مشکی", "#000000", 95_000_000, 95_000_000),
                    /** Same colour from a pricier seller — collapsed into the cheaper offer. */
                    variant(70003, "آبی", "#0000FF", 99_000_000, 100_000_000),
                ],
                default_variant: { warranty: { title_fa: "گارانتی ۱۸ ماهه اکمی" } },
                tags: [{ name: "گوشی تست" }],
                rating: { rate: 90, count: 1200, percentages: { "100": 80, "80": 20 } },
                comments_count: 3,
                questions_count: 1,
                videos: [{ url: "https://video.digikala.com/acme/x1.mp4", title: "معرفی" }],
                properties: { min_price_in_last_month: 88_000_000 },
            },
        },
    };
}

export function basicResponse() {
    return {
        status: 200,
        data: {
            product: {
                id: BASIC_ID,
                title_fa: "گوشی ساده مدل B2",
                title_en: "",
                status: "marketable",
                images: { main: image("basic-main"), list: [] },
                brand: { code: "miscellaneous", title_fa: "متفرقه" },
                breadcrumb: [{ title: "گوشی تست", code: FIXTURE_CATEGORY }, { title: "گوشی ساده مدل B2" }],
                specifications: [{ title: "حافظه", attributes: [{ title: "حافظه داخلی", values: ["256 گیگابایت"] }] }],
                variants: [
                    { id: 80001, status: "marketable", themes: [], price: { selling_price: 20_000_000, rrp_price: 20_000_000 } },
                ],
                tags: [],
            },
        },
    };
}

export function phoneReviewsResponse() {
    return {
        status: 200,
        data: {
            pager: { total_pages: 1 },
            comments: [
                {
                    id: 501,
                    rate: 5,
                    body: "عالیه. برای هماهنگی به ۰۹۱۲۳۴۵۶۷۸۹ زنگ بزنید یا ایمیل بدید test.person@example.com",
                    status: "approved",
                    advantages: [],
                    disadvantages: [],
                    is_buyer: 1,
                    user_name: REAL_REVIEWER,
                    user_id: 123456,
                    social_profile: { username: "real_handle", photo: `${CDN}/avatar.png` },
                    reactions: { likes: 4, dislikes: 1 },
                    created_at: "2 آذر 1405",
                },
                {
                    id: 502,
                    rate: 3,
                    body: "09123456789",
                    status: "approved",
                    is_buyer: 0,
                    user_name: REAL_REVIEWER,
                    created_at: "1 آذر 1405",
                },
            ],
            media_comments: [
                {
                    id: 503,
                    title: "خرید خوبی بود",
                    rate: 4,
                    body: "باتری خوبی دارد.",
                    advantages: ["باتری قوی\r", "صفحه روشن"],
                    disadvantages: ["شارژر ندارد"],
                    is_buyer: true,
                    user_name: REAL_REVIEWER,
                    reactions: { likes: 12, dislikes: 0 },
                    created_at: "15 مهر 1405",
                    files: [{ url: [`${CDN}/digikala-comment-files/r1.jpg?x=1`] }],
                },
            ],
        },
    };
}

export function emptyReviewsResponse() {
    return { status: 200, data: { comments: [], media_comments: [], pager: { total_pages: 0 } } };
}

export function questionsResponse() {
    return {
        status: 200,
        data: {
            pager: { total_pages: 1 },
            questions: [
                {
                    id: 601,
                    text: "شارژر دارد؟",
                    answer_count: 1,
                    sender: REAL_REVIEWER,
                    created_at: "3 آذر 1405",
                    answers: [{ id: 602, text: "خیر", type: "seller", sender: "فروشنده", reactions: { likes: 2, dislikes: 0 } }],
                },
            ],
        },
    };
}

export function brandResponse() {
    return {
        status: 200,
        data: {
            brand: {
                code: "acme",
                title_fa: "اکمی",
                title_en: "Acme",
                logo: { url: [`${CDN}/digikala-brands/acme-logo.png?x=2`] },
                description: "<p>اکمی سازنده گوشی است.</p>",
            },
        },
    };
}

/** Every route of the fixture shop. `omit` drops routes to simulate failures (→ 404). */
export async function shopRoutes(omit: string[] = []): Promise<Map<string, unknown>> {
    const jpeg = await tinyJpeg();
    const routes = new Map<string, unknown>([
        [categoryListingUrl(FIXTURE_CATEGORY, 1), listingResponse()],
        [productUrl(PHONE_ID), phoneResponse()],
        [productUrl(BASIC_ID), basicResponse()],
        [reviewsUrl(PHONE_ID, 1), phoneReviewsResponse()],
        [reviewsUrl(BASIC_ID, 1), emptyReviewsResponse()],
        [questionsUrl(PHONE_ID, 1), questionsResponse()],
        [questionsUrl(BASIC_ID, 1), { status: 200, data: { questions: [], pager: { total_pages: 0 } } }],
        [brandUrl("acme"), brandResponse()],
        [normalizedImage("phone-main"), jpeg],
        [normalizedImage("phone-g1"), jpeg],
        [normalizedImage("phone-g2"), jpeg],
        [normalizedImage("basic-main"), jpeg],
        [expertImage(), jpeg],
        [brandLogo(), jpeg],
    ]);
    for (const url of omit) routes.delete(url);
    return routes;
}
