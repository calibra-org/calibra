/**
 * Small counts this browser remembers (how many lines its cart had, how many delivery methods its
 * province has, how many orders the shopper keeps), so a cached page that is the same for everyone opens
 * on a skeleton of the right size. A hint only: a wrong one costs one redraw, never a wrong action. Just the number is stored.
 *
 * A count becomes tokens on the skeleton's root (`data-lines="l1 l2"`), and each repeated placeholder
 * shows itself with a variant such as `group-data-[lines~=l2]/cart:block`.
 */
export interface CountHint {
    /** The `localStorage` key. */
    key: string;
    /** The root's attribute. */
    attribute: "data-lines" | "data-rates" | "data-rows";
    /** The tokens' letter. */
    prefix: string;
    /** The most placeholders there are. */
    max: number;
}

export const CART_LINES_HINT: CountHint = { key: "raayti.cart_lines", attribute: "data-lines", prefix: "l", max: 4 };
export const RATES_HINT: CountHint = { key: "raayti.rates", attribute: "data-rates", prefix: "r", max: 4 };

/** The hint of an account list (`account/rows-skeleton.tsx`), one key per list. */
export const rowsHint = (
    list: "recent" | "awaiting" | "orders" | "addresses" | "alerts" | "reviews" | "returns" | "lists" | "list",
): CountHint => ({
    key: `raayti.rows.${list}`,
    attribute: "data-rows",
    prefix: "n",
    max: 8,
});

/** The attribute's value for a count: 2 → `l1 l2`. */
export function countTokens(hint: CountHint, count: number): string {
    return Array.from({ length: Math.min(count, hint.max) }, (_, index) => `${hint.prefix}${index + 1}`).join(" ");
}

/** Remember a count for the next page load (best effort; 0 means "known to be empty"). */
export function rememberCount(hint: CountHint, count: number): void {
    try {
        window.localStorage.setItem(hint.key, String(count));
    } catch {
        /** Without storage the skeleton keeps its default size. */
    }
}

/** The remembered count; `undefined` when nothing is known. */
export function rememberedCount(hint: CountHint): number | undefined {
    try {
        const stored = window.localStorage.getItem(hint.key);
        return stored === null ? undefined : Number(stored) || 0;
    } catch {
        return undefined;
    }
}

/**
 * The inline script of `CountHintMark`: runs while the page is parsed, before its first paint. It puts
 * the remembered count on its parent (the skeleton's root; a remembered 0 takes the attribute off) and,
 * with `hide`, hides that shell part through the mark just before it. Fixed text, no input.
 */
export function countHintScript(hint: CountHint, hide?: "bottom-nav"): string {
    const [key, attribute, tokens] = [hint.key, hint.attribute, countTokens(hint, hint.max).split(" ")].map((v) =>
        JSON.stringify(v),
    );
    const mark = hide ? `c.previousElementSibling.setAttribute("data-shell-hide",${JSON.stringify(hide)})` : "";
    return `try{var v=localStorage.getItem(${key}),n=+v,c=document.currentScript,p=c.parentElement;if(n>0){p.setAttribute(${attribute},${tokens}.slice(0,n).join(" "));${mark}}else if(v!==null)p.removeAttribute(${attribute})}catch(e){}`;
}
