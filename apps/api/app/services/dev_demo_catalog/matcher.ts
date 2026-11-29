import type { CategoryNode } from "#database/seed_modules/dev/bulk_catalog_taxonomy";
import { type CategorySearchTerms, DEMO_BRAND_ALIASES } from "#services/dev_demo_catalog/category_terms";
import type { DigikalaProduct, DigikalaProductDetail } from "#services/dev_demo_catalog/digikala";

/**
 * LOCAL-DEV ONLY. Pure matching logic behind `node ace dev:demo-catalog-images`: work out what a bulk
 * demo product *is* (leaf category, brand, model — from the taxonomy that generated it), pick the
 * Digikala search hit that best fits, and derive the realistic name/price overrides. No I/O here, so
 * every rule is unit-tested against hand-written fixtures.
 */

/** What a generated demo product is, recovered from its name + category links. */
export interface DemoProductHint {
    leafSlug: string;
    /** English noun of the leaf ("Headphones", "Camping Tent"), used for realistic English names. */
    nounEn: string;
    brand: string | null;
    model: string | null;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/**
 * Normalise Persian/Latin text for matching: Arabic ي/ك → Persian ی/ک, Persian/Arabic digits →
 * ASCII, ZWNJ / NBSP / `&nbsp;` / punctuation → space, Latin lowercased, whitespace collapsed.
 */
export function normalizeText(input: string | null | undefined): string {
    if (!input) return "";
    let out = input
        .replace(/&nbsp;/g, " ")
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
    out = out.replace(/[۰-۹٠-٩]/g, (d) => String(Math.max(PERSIAN_DIGITS.indexOf(d), ARABIC_DIGITS.indexOf(d))));
    out = out.replace(/[‌‏‎ ،,()[\]{}|/\\:;"'«»!?؟+*_]/g, " ");
    return out.toLowerCase().replace(/\s+/g, " ").trim();
}

/** `true` when `text` starts with the whole words of `prefix` (both normalised). */
function startsWithWords(text: string, prefix: string): boolean {
    const p = normalizeText(prefix);
    return p.length > 0 && (text === p || text.startsWith(`${p} `));
}

/** `true` when the words of `needle` appear as whole words inside `text` (both normalised). */
function containsWords(text: string, needle: string): boolean {
    const n = normalizeText(needle);
    return n.length > 0 && ` ${text} `.includes(` ${n} `);
}

/** Latin tokens worth matching on (model numbers like `wh-1000xm5`, `a52`), lowercased. */
function latinTokens(text: string | null): string[] {
    if (!text) return [];
    return (normalizeText(text).match(/[a-z0-9][a-z0-9.-]*/g) ?? []).filter((t) => t.length >= 2 && !/^\d{1,2}$/.test(t));
}

function nounOf(node: CategoryNode): string {
    const pattern = node.products?.namePatternEn ?? "";
    const noun = pattern
        .replace(/\{brand\}|\{model\}/g, " ")
        .replace(/\bby\b/g, " ")
        .replace(/\s-\s/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return noun || node.en;
}

function leaves(tree: CategoryNode[]): CategoryNode[] {
    const out: CategoryNode[] = [];
    const walk = (nodes: CategoryNode[]) => {
        for (const node of nodes) {
            if (node.products) out.push(node);
            if (node.children) walk(node.children);
        }
    };
    walk(tree);
    return out;
}

/**
 * Recover leaf / brand / model of a bulk demo product. The bulk seeder links each product to its own
 * leaf plus 0–2 random extra categories, so the leaf is the linked one whose English noun, brand pool
 * and model pool best explain the product's name. `null` when no linked category is a bulk leaf.
 */
export function productHint(
    input: { nameEn: string; nameFa: string; categorySlugs: string[] },
    tree: CategoryNode[],
): DemoProductHint | null {
    const name = normalizeText(input.nameEn);
    const nameFa = normalizeText(input.nameFa);
    let best: { node: CategoryNode; score: number; brand: string | null; model: string | null } | null = null;
    for (const node of leaves(tree)) {
        if (!input.categorySlugs.includes(node.slugBase)) continue;
        const spec = node.products!;
        const noun = normalizeText(nounOf(node));
        const brand = spec.brands.find((b) => containsWords(name, b) || containsWords(nameFa, b)) ?? null;
        const model = spec.models.find((m) => containsWords(name, m) || containsWords(nameFa, m)) ?? null;
        const score = (noun && name.endsWith(noun) ? 4 : 0) + (model ? 2 : 0) + (brand ? 1 : 0);
        if (best === null || score > best.score) best = { node, score, brand, model };
    }
    if (best === null) return null;
    return { leafSlug: best.node.slugBase, nounEn: nounOf(best.node), brand: best.brand, model: best.model };
}

/** The demo model as Digikala words it (`modelAliases`), else as generated. */
function modelText(hint: DemoProductHint, terms: CategorySearchTerms): string {
    if (!hint.model) return "";
    return terms.modelAliases?.[hint.model] ?? hint.model;
}

/** Title-start gates for a leaf: the configured prefixes, or the model's first word when none. */
function gatePrefixes(hint: DemoProductHint, terms: CategorySearchTerms): string[] {
    if (terms.prefixes.length > 0) return terms.prefixes;
    const first = normalizeText(modelText(hint, terms)).split(" ")[0];
    return first ? [first] : [];
}

/** Persian spelling of a demo brand on Digikala, when known. */
function brandAlias(brand: string | null, aliases: Record<string, string>): string | null {
    return brand ? (aliases[brand] ?? null) : null;
}

/**
 * Search texts to try, most specific first: the leaf query plus the brand (its Persian spelling when
 * known, else the Latin name; the demo's Persian-only brands are invented, so they are left out),
 * then the bare leaf query.
 */
export function searchQueries(
    hint: DemoProductHint,
    terms: CategorySearchTerms,
    aliases: Record<string, string> = DEMO_BRAND_ALIASES,
): string[] {
    const base = terms.query.replace("{model}", modelText(hint, terms)).replace(/\s+/g, " ").trim();
    if (!base) return [];
    const queries: string[] = [];
    const brand = brandAlias(hint.brand, aliases) ?? (hint.brand && /^[A-Za-z]/.test(hint.brand) ? hint.brand : null);
    if (brand) queries.push(`${base} ${brand}`);
    queries.push(base);
    return queries;
}

/**
 * Score one Digikala hit for a demo product, or `null` when it fails a gate (no image, title does
 * not lead with the product type, a required word is missing, an excluded word is present).
 *
 * Points: type prefix 20 · brand match 15 · each shared model token 8 (max 16) · has a price 2 ·
 * already given to another product in this run −25 (so photos stay distinct while candidates last) ·
 * search rank −0.1 per position (Digikala's relevance breaks ties).
 */
export function scoreCandidate(
    candidate: DigikalaProduct,
    hint: DemoProductHint,
    terms: CategorySearchTerms,
    used: ReadonlySet<number> = new Set(),
    aliases: Record<string, string> = DEMO_BRAND_ALIASES,
): number | null {
    if (candidate.imageUrl === null) return null;
    const title = normalizeText(candidate.titleFa);
    if (!gatePrefixes(hint, terms).some((prefix) => startsWithWords(title, prefix))) return null;
    if (terms.mustContain && !terms.mustContain.some((word) => containsWords(title, word))) return null;
    if (terms.exclude?.some((word) => containsWords(title, word))) return null;

    let score = 20;
    if (hint.brand) {
        const names = [hint.brand, brandAlias(hint.brand, aliases)].filter((n): n is string => Boolean(n)).map(normalizeText);
        const brandFa = normalizeText(candidate.brandFa);
        const titleEn = normalizeText(candidate.titleEn);
        if (names.some((name) => containsWords(title, name) || containsWords(titleEn, name) || brandFa === name)) score += 15;
    }
    const haystack = new Set([...latinTokens(candidate.titleFa), ...latinTokens(candidate.titleEn)]);
    const shared = latinTokens(hint.model).filter((token) => haystack.has(token)).length;
    score += Math.min(16, shared * 8);
    if (candidate.sellingPrice !== null) score += 2;
    if (used.has(candidate.id)) score -= 25;
    return score - candidate.rank * 0.1;
}

/** The best-scoring hit, or `null` when none passes the gates. */
export function pickBestCandidate(
    candidates: readonly DigikalaProduct[],
    hint: DemoProductHint,
    terms: CategorySearchTerms,
    used: ReadonlySet<number> = new Set(),
    aliases: Record<string, string> = DEMO_BRAND_ALIASES,
): { candidate: DigikalaProduct; score: number } | null {
    let best: { candidate: DigikalaProduct; score: number } | null = null;
    for (const candidate of candidates) {
        const score = scoreCandidate(candidate, hint, terms, used, aliases);
        if (score !== null && (best === null || score > best.score)) best = { candidate, score };
    }
    return best;
}

/** Below this discount Digikala shows no strike-through, so neither do we. */
const MIN_SALE_DISCOUNT = 0.03;

/**
 * Realistic prices (Rial minor units — Digikala's API already speaks Rial, so no Toman ×10 here):
 * the list price becomes `regular`, the selling price becomes `sale` when it is at least 3% lower.
 * `null` when the product has no price (unavailable on Digikala) — keep the demo price then.
 */
export function realisticPrices(
    product: Pick<DigikalaProduct, "sellingPrice" | "rrpPrice">,
): { regular: number; sale: number | null } | null {
    const selling = product.sellingPrice;
    if (selling === null) return null;
    const rrp = product.rrpPrice !== null && product.rrpPrice > selling ? product.rrpPrice : selling;
    const discounted = rrp > selling && (rrp - selling) / rrp >= MIN_SALE_DISCOUNT;
    return { regular: discounted ? rrp : selling, sale: discounted ? selling : null };
}

/** Cut a long Digikala title at a word boundary (they often run to 150+ characters of specs). */
export function shortenTitle(title: string, max = 110): string {
    const clean = title
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (clean.length <= max) return clean;
    const cut = clean.slice(0, max);
    const lastSpace = cut.lastIndexOf(" ");
    return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s،,\-–(]+$/, "");
}

function titleCase(word: string): string {
    return word
        .split(/([\s-])/)
        .map((part) => (/^[a-z]/.test(part) ? part[0].toUpperCase() + part.slice(1) : part))
        .join("");
}

/** English brand name from the product page (`title_en`, else the URL code), when it is Latin. */
export function brandNameEn(brand: DigikalaProductDetail["brand"]): string | null {
    if (!brand || brand.miscellaneous) return null;
    const candidate = brand.titleEn && /^[A-Za-z0-9]/.test(brand.titleEn) ? brand.titleEn : brand.code.replace(/-/g, " ");
    return /^[A-Za-z0-9]/.test(candidate) ? titleCase(candidate.trim()) : null;
}

/** The Latin model segment after "مدل" in a Persian title ("… مدل Galaxy A57 دو سیم‌کارت" → "Galaxy A57"). */
export function latinModel(titleFa: string): string | null {
    /** Stray Arabic diacritics sometimes precede the Latin model ("مدل ُSoundLink"). */
    const clean = titleFa.replace(/&nbsp;/g, " ").replace(/[ً-ٰٟ]/g, "");
    const match = clean.match(/مدل\s+([A-Za-z0-9][A-Za-z0-9 .\-+/]*)/);
    if (!match) return null;
    const words = match[1].trim().split(/\s+/).slice(0, 5).join(" ");
    return words.length >= 2 ? words : null;
}

/**
 * Realistic fa + en names for a matched product. fa is Digikala's own title (shortened). en is
 * Digikala's `title_en` when it has one, else "<Brand> <Latin model> <leaf noun>"; with no brand
 * and no wordy Latin model, just the leaf noun ("Stroller") — plain, but never a demo name that
 * contradicts the photo.
 */
export function realisticNames(detail: DigikalaProductDetail, hint: DemoProductHint): { fa: string; en: string } {
    const fa = shortenTitle(detail.titleFa);
    if (detail.titleEn && /^[A-Za-z0-9]/.test(detail.titleEn)) return { fa, en: shortenTitle(detail.titleEn) };
    const brand = brandNameEn(detail.brand);
    const model = latinModel(detail.titleFa);
    /** Without a brand, a bare code like "202" is no name — only a wordy model ("Zapp Xtra") stands alone. */
    if (!brand && (!model || (model.match(/[A-Za-z]/g) ?? []).length < 3)) return { fa, en: hint.nounEn };
    const parts = [brand, model, hint.nounEn].filter((part): part is string => Boolean(part));
    /** Don't repeat the brand when the model already starts with it ("Apple Apple iPad"). */
    if (brand && model && model.toLowerCase().startsWith(brand.toLowerCase())) parts.shift();
    return { fa, en: shortenTitle(parts.join(" ")) };
}
