/**
 * The way from the sign-in page to raayti.com's sign-up, for a visitor who has no shop yet. Pure, so the
 * rules are unit tested; the page passes `process.env.MARKETING_URL` (runtime, server only).
 */

/** `<site>/signup?ref=login`, or `null` when the site's address is not configured or not a web address. */
export function signupUrl(marketingUrl: string | undefined): string | null {
    const raw = marketingUrl?.trim();
    if (!raw) return null;
    try {
        const url = new URL("/signup", raw);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        url.searchParams.set("ref", "login");
        return url.toString();
    } catch {
        return null;
    }
}

/**
 * Whether "no shop yet? create one" belongs on this sign-in: not when the visitor came to accept an
 * invitation or to connect an AI app, where a new shop is not what they are here for.
 */
export function offersSignup(next: string): boolean {
    return !/^(\/en|\/fa)?\/(invite|oauth)(\/|\?|#|$)/.test(next);
}
