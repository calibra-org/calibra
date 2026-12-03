/**
 * Pure helpers for the demo-shop importer — kept free of database imports so unit tests and the
 * command can use them without booting Lucid.
 */

/** `"bluetooth-headphone"` → `"Bluetooth Headphone"`. */
export function titleCaseFromCode(code: string): string {
    return code
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
}

/**
 * Named entities the source marketplaces' text fields carry (counted over the crawl cache), plus the
 * markup-significant five. A name not listed is left as written rather than guessed at.
 */
const NAMED_ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    zwnj: "‌",
    zwj: "‍",
    lrm: "‎",
    rlm: "‏",
    shy: "­",
    laquo: "«",
    raquo: "»",
    lsquo: "‘",
    rsquo: "’",
    ldquo: "“",
    rdquo: "”",
    ndash: "–",
    mdash: "—",
    hellip: "…",
    bull: "•",
    middot: "·",
    times: "×",
    divide: "÷",
    plusmn: "±",
    deg: "°",
    copy: "©",
    reg: "®",
    trade: "™",
};

/**
 * Decodes HTML entities (named, decimal and hex) in ONE pass, so `&amp;laquo;` becomes the text
 * `&laquo;` and is never decoded twice. Unknown names and invalid code points stay as written.
 */
export function decodeHtmlEntities(text: string): string {
    return text.replace(/&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, (whole, body: string) => {
        if (body.startsWith("#")) {
            const hex = body[1] === "x" || body[1] === "X";
            const code = hex ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
            return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
        }
        return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    });
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * The demo shop is ours, not the source's: mentions of the source marketplace in copied copy
 * ("…عرضه‌شده در دیجی‌کالا", "سرویس ویژه دیجی کالا") are replaced by a neutral "this store", so no
 * page claims to be Digikala / Digistyle.
 */
export function neutralizeSource(text: string): string;
export function neutralizeSource(text: string | null): string | null;
export function neutralizeSource(text: string | null): string | null {
    if (text === null) return null;
    return text.replace(/دیجی[\s‌]?(کالا|استایل)/g, "فروشگاه").replace(/digi[\s-]?(kala|style)(\.com)?/gi, "the store");
}

/** Plain text → `<p>` paragraphs (blank-line or newline separated), escaped. */
export function paragraphs(text: string | null | undefined): string {
    if (!text) return "";
    return text
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join("\n");
}

/**
 * Build the product description HTML from the intro text and the expert-review sections. Every
 * fragment is generated here from plain text (escaped) and from image URLs already re-hosted in the
 * shop's own media bucket (`hosted` maps source URL → our URL; unhosted images are dropped), so no
 * source markup, external link, script or iframe can reach the page.
 */
export function buildDescriptionHtml(
    intro: string | null,
    sections: Array<{ title: string; blocks: Array<{ kind: "text"; text: string } | { kind: "image"; url: string }> }>,
    hosted: Map<string, string>,
    alt: string,
): string {
    const parts: string[] = [];
    const introHtml = paragraphs(intro);
    if (introHtml) parts.push(introHtml);
    for (const section of sections) {
        const body: string[] = [];
        for (const block of section.blocks) {
            if (block.kind === "text") {
                const html = paragraphs(block.text);
                if (html) body.push(html);
            } else {
                const url = hosted.get(block.url);
                if (url) body.push(`<figure><img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy"></figure>`);
            }
        }
        if (body.length === 0) continue;
        if (section.title) parts.push(`<h3>${escapeHtml(section.title)}</h3>`);
        parts.push(...body);
    }
    return parts.join("\n");
}

/** Deterministic PRNG (mulberry32) so a re-import picks the same stock numbers. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Realistic stock for a demo product/variation: ~8% out of stock, ~12% low (1–3), the rest 4–60,
 * deterministic per source id.
 */
export function demoStock(sourceId: number): number {
    const random = seededRandom(sourceId * 7919);
    const roll = random();
    if (roll < 0.08) return 0;
    if (roll < 0.2) return 1 + Math.floor(random() * 3);
    return 4 + Math.floor(random() * 57);
}

/**
 * Regular / sale price from the source's list (rrp) and selling price, in Rial. A discount under 3%
 * is noise (rounding on the source) and is ignored.
 */
export function demoPrices(selling: number | null, rrp: number | null): { regular: number; sale: number | null } | null {
    if (selling === null && rrp === null) return null;
    const regular = Math.max(rrp ?? 0, selling ?? 0);
    const sale = selling !== null && selling < regular * 0.97 ? selling : null;
    return { regular, sale };
}

/**
 * Real vote rows for a demo review: the source's like / dislike tallies become votes by distinct
 * demo customers of the shop, so the counters the storefront shows are backed by voters. The shop
 * has far fewer customers than the source has voters, so the tallies are capped at the roster (likes
 * first, dislikes from the customers left); the review's own author never votes. Deterministic per
 * review: a re-run picks the same voters.
 */
export function planDemoVotes(
    reviewId: number,
    source: { likes: number; dislikes: number },
    customerIds: number[],
    authorId: number | null = null,
): Array<{ customerId: number; value: 1 | -1 }> {
    const voters = customerIds.filter((id) => id !== authorId);
    const random = seededRandom(reviewId * 104_729);
    for (let i = voters.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [voters[i], voters[j]] = [voters[j], voters[i]];
    }
    const likes = Math.min(Math.max(0, Math.round(source.likes)), voters.length);
    const dislikes = Math.min(Math.max(0, Math.round(source.dislikes)), voters.length - likes);
    return [
        ...voters.slice(0, likes).map((customerId) => ({ customerId, value: 1 as const })),
        ...voters.slice(likes, likes + dislikes).map((customerId) => ({ customerId, value: -1 as const })),
    ];
}
