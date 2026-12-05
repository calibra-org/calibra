/**
 * The FAQ's questions, in PLAN §3.1 row 12 order, as keys of the `faq` namespace. Two are gated:
 *
 * - `payouts` waits for the owner's answer (PLAN §6 #9): while `faq.payouts.a` is empty it is left out.
 * - `trial` describes the 14-day trial, which exists only once self-serve signup opens (P9).
 */
export const FAQ_KEYS = [
    "enamad",
    "gateways",
    "payouts",
    "carriers",
    "sms",
    "migrate",
    "domain",
    "leaving",
    "pricing",
    "trial",
] as const;

export type FaqKey = (typeof FAQ_KEYS)[number];

/** The questions that render, given whether signup is open and which answers are filled. */
export function visibleFaqKeys({ signupOpen, hasAnswer }: { signupOpen: boolean; hasAnswer: (key: FaqKey) => boolean }) {
    return FAQ_KEYS.filter((key) => (key === "trial" ? signupOpen : true) && hasAnswer(key));
}

/** Plain text for JSON-LD: the `<bdi>` tags of the catalog removed, whitespace collapsed. */
export function plainAnswer(raw: string): string {
    return raw
        .replace(/<\/?bdi>/g, "")
        .replace(/\s+/g, " ")
        .trim();
}
