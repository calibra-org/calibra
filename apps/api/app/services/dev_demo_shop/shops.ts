import { SHOWCASE_SHOPS } from "#services/dev_demo_shop/showcase_shops";
import type { SourceName } from "#services/dev_demo_shop/types";
import type { BrandingSettingsInput } from "#services/storefront_branding_service";

/**
 * LOCAL-DEV ONLY. The dev demo shops `node ace dev:demo-shop` can build, each a focused real-world
 * catalog sourced from one department of a public Digikala-family site. The identity (name,
 * tagline, about text, palette) is ours — never the source's brand.
 *
 * `roots` are the source's listing categories that become the shop's top-level menu, in menu
 * order; `weight` decides each root's share of `--count` (largest remainder). Deeper levels come
 * from each product's own breadcrumb, so the tree mirrors the source's real hierarchy.
 */
export interface DemoShopRoot {
    /** Source category code (`/search/category-<code>/`). */
    code: string;
    titleEn: string;
    /** The menu name when the source's own does not fit (a root that is the rest of a broader category). */
    titleFa?: string;
    weight: number;
    /** The lucide icon (kebab-case) the shop's menus show for this category; must be a canonical lucide name. */
    icon?: string;
    /** Optional top-level parent (e.g. Men / Women / Kids) the root sits under in the shop's menu. */
    group?: { code: string; titleFa: string; titleEn: string; icon?: string };
}

/** What a product must have to be picked; a preset without it takes the best sellers as they come. */
export interface DemoShopQuality {
    /** Photos the source must have. */
    minImages: number;
    /** 0–100, checked only on a product that has ratings. */
    minRating: number;
    /** Titles never taken. */
    exclude: RegExp;
    /** Share of a root's cheapest candidates left out (0–1): best sellers alone are mostly small change. */
    skipCheapest: number;
    /** The main photo is a sharp picture on a plain light ground: the first such photo leads, a product with none is left out. */
    cleanMainPhoto: boolean;
    /** How many of the first photos may lead (default 5); 1 where later ones show the packaging. */
    leadWithin?: number;
    /** The lead photo's top corners are empty too (no badge). */
    plainTopCorners?: boolean;
    /** Products of one root whose titles start alike (one model in many designs). */
    maxPerLine: number;
}

export interface DemoShopPreset {
    slug: string;
    source: SourceName;
    /** Source department the roots belong to (for the manifest + docs). */
    department: string;
    name: { fa: string; en: string };
    tagline: { fa: string; en: string };
    about: { fa: string; en: string };
    ownerEmail: string;
    /** Tenants created by the command (vs. the seeded demo tenants it repopulates). */
    provision: boolean;
    palette: NonNullable<BrandingSettingsInput["palette"]>;
    roots: DemoShopRoot[];
    quality?: DemoShopQuality;
    /** Reviews written by us instead of the source's. */
    ownReviews?: boolean;
    /** Source ids turned down by eye; the next best product takes the place. */
    rejected?: readonly number[];
}

export const DEMO_SHOP_PASSWORD = "Passw0rd1!";

export const DEMO_SHOPS: Record<string, DemoShopPreset> = {
    electro: {
        slug: "electro",
        source: "digikala",
        department: "electronic-devices",
        name: { fa: "ولتا", en: "Volta" },
        tagline: { fa: "تکنولوژی که هر روز همراه توست", en: "Tech that keeps up with you" },
        about: {
            fa: "ولتا فروشگاه تخصصی کالای دیجیتال است: گوشی، لپ‌تاپ، تبلت، هدفون، ساعت هوشمند و لوازم جانبی، با گارانتی معتبر، ارسال سریع و مشاوره‌ی پیش از خرید.",
            en: "Volta is a specialist electronics store: phones, laptops, tablets, headphones, smartwatches and accessories, with genuine warranties, fast delivery and pre-purchase advice.",
        },
        ownerEmail: "admin@electro.raayti.dev",
        provision: true,
        palette: {
            background: "oklch(99% 0.004 180)",
            foreground: "oklch(19% 0.03 220)",
            muted: "oklch(96% 0.01 180)",
            mutedForeground: "oklch(48% 0.02 220)",
            border: "oklch(90% 0.012 190)",
            accent: "oklch(60% 0.14 175)",
            accentForeground: "oklch(99% 0 0)",
        },
        roots: [
            { code: "mobile-phone", titleEn: "Mobile Phones", weight: 22, icon: "smartphone" },
            { code: "laptop", titleEn: "Laptops", weight: 12, icon: "laptop" },
            { code: "tablet-ebook-reader", titleEn: "Tablets & E-readers", weight: 8, icon: "tablet" },
            { code: "headphone", titleEn: "Headphones & Earbuds", weight: 14, icon: "headphones" },
            { code: "wearable-gadget", titleEn: "Smartwatches & Bands", weight: 10, icon: "watch" },
            { code: "accessories-main", titleEn: "Accessories", weight: 14, icon: "cable" },
            { code: "computer-parts", titleEn: "Computers & Peripherals", weight: 8, icon: "monitor" },
            { code: "camera", titleEn: "Cameras", weight: 6, icon: "camera" },
            { code: "game-console", titleEn: "Gaming Consoles", weight: 6, icon: "gamepad-2" },
        ],
    },
    aurora: {
        slug: "aurora",
        source: "digikala",
        department: "light-brightness",
        name: { fa: "آرورا", en: "Aurora" },
        tagline: { fa: "روشنایی برای هر روز", en: "Light for every day" },
        about: {
            fa: "آرورا فروشگاه تخصصی نور و روشنایی است: لامپ‌های LED و هوشمند، لوستر و دیوارکوب، چراغ مطالعه، ریسه و نورپردازی فضای باز، برای خانه‌ای گرم و روشن.",
            en: "Aurora is a lighting specialist: LED and smart bulbs, chandeliers and wall lights, desk lamps, string lights and outdoor lighting for a warm, bright home.",
        },
        ownerEmail: "admin@bulk.raayti.dev",
        provision: false,
        palette: {
            background: "oklch(99% 0.006 85)",
            foreground: "oklch(21% 0.03 60)",
            muted: "oklch(96% 0.014 85)",
            mutedForeground: "oklch(48% 0.03 60)",
            border: "oklch(90% 0.02 85)",
            accent: "oklch(70% 0.15 75)",
            accentForeground: "oklch(20% 0.03 60)",
        },
        roots: [
            { code: "lamp", titleEn: "Bulbs", weight: 22, icon: "lightbulb" },
            { code: "hanging-lamps", titleEn: "Chandeliers & Wall Lights", weight: 20, icon: "lamp-ceiling" },
            { code: "lights", titleEn: "Lamps & Desk Lights", weight: 20, icon: "lamp-desk" },
            { code: "string-and-neon-lights", titleEn: "String & Neon Lights", weight: 14, icon: "sparkles" },
            { code: "outdoor-lights", titleEn: "Outdoor & Floodlights", weight: 12, icon: "lamp-wall-up" },
            { code: "light-board", titleEn: "Light Boards", weight: 4, icon: "presentation" },
            { code: "light-accessories", titleEn: "Lighting Accessories", weight: 8, icon: "plug" },
        ],
    },
    mehr: {
        slug: "mehr",
        source: "digikala",
        department: "personal-appliance",
        name: { fa: "مهر", en: "Mehr" },
        tagline: { fa: "مراقبت با مهر، زیبایی هر روز", en: "Care with warmth, beauty every day" },
        about: {
            fa: "مهر فروشگاه آرایشی و مراقبتی است: مراقبت پوست و مو، آرایش، عطر و لوازم شخصی برقی، اصل و با تاریخ مصرف معتبر.",
            en: "Mehr is a beauty and personal-care store: skin and hair care, make-up, fragrance and personal electrical care — authentic, with valid expiry dates.",
        },
        ownerEmail: "admin@mehr.raayti.dev",
        provision: false,
        palette: {
            background: "oklch(98% 0.012 70)",
            foreground: "oklch(22% 0.03 50)",
            muted: "oklch(95% 0.02 70)",
            mutedForeground: "oklch(48% 0.03 50)",
            border: "oklch(89% 0.022 60)",
            accent: "oklch(64% 0.16 45)",
            accentForeground: "oklch(99% 0 0)",
        },
        roots: [
            { code: "face-and-body-cream", titleEn: "Skin Care", weight: 18, icon: "droplets" },
            { code: "face", titleEn: "Face Make-up", weight: 12, icon: "brush" },
            { code: "eye-and-eyebrow", titleEn: "Eye Make-up", weight: 8, icon: "eye" },
            { code: "lip", titleEn: "Lip Make-up", weight: 8, icon: "heart" },
            { code: "nail-care", titleEn: "Nails", weight: 5, icon: "hand" },
            { code: "hair-care", titleEn: "Hair Care", weight: 12, icon: "scissors" },
            { code: "perfume-all", titleEn: "Fragrance", weight: 15, icon: "spray-can" },
            { code: "body-care", titleEn: "Bath & Body", weight: 10, icon: "soap-dispenser-droplet" },
            { code: "electrical-personal-care", titleEn: "Personal Electricals", weight: 12, icon: "plug-zap" },
        ],
    },
};

const MEN = { code: "mens-apparel", titleFa: "مردانه", titleEn: "Men", icon: "mars" };
const WOMEN = { code: "womens-apparel", titleFa: "زنانه", titleEn: "Women", icon: "venus" };
const KIDS = { code: "kids-apparel-group", titleFa: "بچگانه", titleEn: "Kids", icon: "baby" };

/**
 * The one clothing shop, sourced from digistyle.com. Kasra's existing identity ("جسارت در سادگی" —
 * boldness in simplicity, a bold violet accent) already reads as a fashion label, so it becomes the
 * fashion shop; Mehr's warm amber "kindness in every purchase" fits beauty & personal care instead.
 */
DEMO_SHOPS.kasra = {
    slug: "kasra",
    source: "digistyle",
    department: "apparel",
    name: { fa: "کسری", en: "Kasra" },
    tagline: { fa: "جسارت در سادگی", en: "Boldness in simplicity" },
    about: {
        fa: "کسری فروشگاه مد و پوشاک است: لباس، کفش، کیف و اکسسوری زنانه، مردانه و بچگانه از برندهای محبوب، با راهنمای سایز و تعویض آسان.",
        en: "Kasra is a fashion store: women's, men's and kids' clothing, shoes, bags and accessories from popular brands, with size help and easy exchanges.",
    },
    ownerEmail: "admin@kasra.raayti.dev",
    provision: false,
    palette: {
        background: "oklch(99% 0.006 300)",
        foreground: "oklch(18% 0.03 300)",
        muted: "oklch(96% 0.012 300)",
        mutedForeground: "oklch(50% 0.03 300)",
        border: "oklch(90% 0.015 300)",
        accent: "oklch(56% 0.2 300)",
        accentForeground: "oklch(99% 0 0)",
    },
    roots: [
        { code: "women-clothing", titleEn: "Women's Clothing", weight: 20, icon: "shirt", group: WOMEN },
        { code: "women-shoes", titleEn: "Women's Shoes", weight: 9, icon: "footprints", group: WOMEN },
        { code: "women-accessories", titleEn: "Women's Bags & Accessories", weight: 8, icon: "shopping-bag", group: WOMEN },
        { code: "women-sportwear", titleEn: "Women's Sportswear", weight: 5, icon: "dumbbell", group: WOMEN },
        { code: "men-clothing", titleEn: "Men's Clothing", weight: 18, icon: "shirt", group: MEN },
        { code: "men-shoes", titleEn: "Men's Shoes", weight: 9, icon: "footprints", group: MEN },
        { code: "men-accessories", titleEn: "Men's Bags & Accessories", weight: 6, icon: "briefcase", group: MEN },
        { code: "men-sportswear", titleEn: "Men's Sportswear", weight: 5, icon: "dumbbell", group: MEN },
        { code: "kids-apparel", titleEn: "Kids' Clothing & Shoes", weight: 12, icon: "baby", group: KIDS },
    ],
};

for (const preset of SHOWCASE_SHOPS) DEMO_SHOPS[preset.slug] = preset;

/** Largest-remainder split of `count` over the roots' weights. */
export function rootQuotas(roots: DemoShopRoot[], count: number): Map<string, number> {
    const total = roots.reduce((sum, root) => sum + root.weight, 0);
    const raw = roots.map((root) => ({ code: root.code, exact: (count * root.weight) / total }));
    const quotas = new Map(raw.map((r) => [r.code, Math.floor(r.exact)]));
    let left = count - [...quotas.values()].reduce((a, b) => a + b, 0);
    for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
        if (left <= 0) break;
        quotas.set(r.code, (quotas.get(r.code) ?? 0) + 1);
        left -= 1;
    }
    return quotas;
}

/** Every category code → icon the presets assign (roots and their Men / Women / Kids groups). */
export function demoShopCategoryIcons(preset: DemoShopPreset): Map<string, string> {
    const icons = new Map<string, string>();
    for (const root of preset.roots) {
        if (root.icon) icons.set(root.code, root.icon);
        if (root.group?.icon) icons.set(root.group.code, root.group.icon);
    }
    return icons;
}
