import { foldSearchText } from "@raayti/links";

/**
 * Describe-first helpers (`docs/support.md` §2 "Start flow", principle 1): the topic a member's text
 * and current page imply, and the help snippets worth showing beside the form. Pure: the callers
 * load the topics and snippets and pass them in. Matching runs on folded text (`@raayti/links`:
 * Arabic ي/ك, ZWNJ, digits, case), so «زرین‌پال», «زرينپال» and «ZarinPal» all hit one keyword.
 */

/** What inference needs of a topic. */
export interface InferableTopic {
    key: string;
    keywords: readonly string[];
    routePrefixes: readonly string[];
    position: number;
}

/** What ranking needs of a snippet. */
export interface RankableSnippet {
    id: number;
    categoryKey: string | null;
    keywords: readonly string[];
    routePrefix: string | null;
    position: number;
}

export interface TopicGuess {
    key: string | null;
    /** Why: the page the member is on, the words they wrote, or both. */
    source: "route" | "keywords" | "both" | null;
    score: number;
}

const ROUTE_WEIGHT = 3;
const KEYWORD_WEIGHT = 2;

/**
 * The dashboard path without its locale and shop segments: `/fa/aurora/orders/12` and
 * `/aurora/orders/12` both read as `/orders/12`. Query strings and fragments are dropped.
 */
export function normalizeRoute(route: string | null | undefined): string | null {
    if (!route) return null;
    const path = route.split(/[?#]/)[0]!.trim();
    if (!path.startsWith("/")) return null;
    const parts = path.split("/").filter(Boolean);
    if (parts[0] === "fa" || parts[0] === "en") parts.shift();
    return `/${parts.join("/")}`;
}

/** Whether `route` is `prefix` or below it, with or without the shop's slug in front. */
export function routeMatches(route: string | null, prefix: string): boolean {
    if (!route || !prefix.startsWith("/")) return false;
    const clean = prefix.replace(/\/+$/, "");
    const candidates = [route, `/${route.split("/").filter(Boolean).slice(1).join("/")}`];
    return candidates.some((candidate) => candidate === clean || candidate.startsWith(`${clean}/`));
}

/** How many of `keywords` the folded text contains. */
export function keywordHits(foldedText: string, keywords: readonly string[]): number {
    if (foldedText.length === 0) return 0;
    let hits = 0;
    for (const keyword of keywords) {
        const folded = foldSearchText(keyword);
        if (folded.length >= 2 && foldedText.includes(folded)) hits += 1;
    }
    return hits;
}

/**
 * The topic a description and the current page imply. The page counts once (a member on an order
 * writing about the order), each keyword the text contains counts again; the best score wins and a
 * tie goes to the topic higher in the console's order. No signal → `null` (the form shows «سایر»
 * only once the member picks it).
 */
export function inferTopic(text: string, route: string | null | undefined, topics: readonly InferableTopic[]): TopicGuess {
    const folded = foldSearchText(text ?? "");
    const path = normalizeRoute(route);
    let best: TopicGuess = { key: null, source: null, score: 0 };
    let bestPosition = Number.POSITIVE_INFINITY;
    for (const topic of topics) {
        const onRoute = topic.routePrefixes.some((prefix) => routeMatches(path, prefix));
        const hits = keywordHits(folded, topic.keywords);
        const score = (onRoute ? ROUTE_WEIGHT : 0) + hits * KEYWORD_WEIGHT;
        if (score === 0) continue;
        if (score > best.score || (score === best.score && topic.position < bestPosition)) {
            const source = onRoute && hits > 0 ? "both" : onRoute ? "route" : "keywords";
            best = { key: topic.key, source, score };
            bestPosition = topic.position;
        }
    }
    return best;
}

/**
 * The help snippets to show beside the form, best first. A snippet needs a keyword in the text; with
 * no text yet, the ones for the current page or the chosen topic show instead.
 */
export function rankSnippets<T extends RankableSnippet>(
    text: string,
    route: string | null | undefined,
    categoryKey: string | null | undefined,
    snippets: readonly T[],
    limit = 3,
): T[] {
    const folded = foldSearchText(text ?? "");
    const path = normalizeRoute(route);
    const scored: Array<{ snippet: T; score: number }> = [];
    for (const snippet of snippets) {
        const hits = keywordHits(folded, snippet.keywords);
        const onRoute = snippet.routePrefix ? routeMatches(path, snippet.routePrefix) : false;
        const onTopic = !!categoryKey && snippet.categoryKey === categoryKey;
        const eligible = hits > 0 || (folded.length === 0 && (onRoute || onTopic));
        if (!eligible) continue;
        scored.push({ snippet, score: hits * KEYWORD_WEIGHT + (onRoute ? 2 : 0) + (onTopic ? 2 : 0) });
    }
    scored.sort((a, b) => b.score - a.score || a.snippet.position - b.snippet.position || a.snippet.id - b.snippet.id);
    return scored.slice(0, limit).map((entry) => entry.snippet);
}
