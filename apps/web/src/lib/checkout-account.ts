/**
 * Guest buyer → account at checkout: the pure rules both templates share. The shopper's mobile is
 * verified with a one-time code just before the order is placed; only then does the API create (or
 * sign in to) the account that owns the number.
 */

/** Seconds before "send the code again" unlocks (the API allows 3 codes per 10 minutes). */
export const CHECKOUT_RESEND_SECONDS = 60;

/** Digits in the API's one-time code. */
export const CHECKOUT_CODE_LENGTH = 6;

/** Whether "place order" must verify the buyer's mobile first. A signed-in shopper never does. */
export function needsPhoneVerification(input: { signedIn: boolean; guestAutoAccount: boolean; verified: boolean }): boolean {
    return !input.signedIn && input.guestAutoAccount && !input.verified;
}

/** Codes of a failed code request / check that belong in the verification step, not on the form. */
const VERIFICATION_CODES = new Set([
    "E_PHONE_INVALID",
    "E_INVALID_OTP",
    "E_OTP_LOCKED",
    "E_OTP_RATE_LIMITED",
    "E_STAFF_ACCOUNT",
    "E_ACCOUNT_LOCKED",
    "E_TOO_MANY_REQUESTS",
]);

/**
 * Where a refusal during verification is shown: `step` keeps the verification open with the
 * message (wrong code, too many codes, a bad number), `form` closes it and lets the checkout show
 * the problem where it belongs (an address field, the cart, a network failure).
 */
export function verificationFailureTarget(failure: { code: string | null; field: string | null }): "step" | "form" {
    if (failure.field === "verifyPhone") return "step";
    if (failure.code && VERIFICATION_CODES.has(failure.code)) return "step";
    return "form";
}

/** What the success page tells a buyer whose order just signed them up or in. */
export interface AccountWelcome {
    created: boolean;
    claimedOrders: number;
}

const WELCOME_KEY = "calibra:checkout-account";

/** The note once read in this page's lifetime: a remounted reader (React strict mode) gets it again. */
let taken: AccountWelcome | null | undefined;

/**
 * Remember, for the success page, that this order created (or signed in to) the buyer's account.
 * Session storage survives the payment gateway round-trip in the same tab; blocked storage only
 * loses the friendly note.
 */
export function rememberAccountWelcome(welcome: AccountWelcome): void {
    taken = undefined;
    try {
        window.sessionStorage.setItem(WELCOME_KEY, JSON.stringify(welcome));
    } catch {
        /** Storage blocked (private mode): the success page simply shows no note. */
    }
}

/** Read and forget the note (shown once per page load). */
export function takeAccountWelcome(): AccountWelcome | null {
    if (taken !== undefined) return taken;
    try {
        const raw = window.sessionStorage.getItem(WELCOME_KEY);
        window.sessionStorage.removeItem(WELCOME_KEY);
        taken = parseAccountWelcome(raw);
    } catch {
        taken = null;
    }
    return taken;
}

/** A stored note, or `null` for anything malformed. Pure. */
export function parseAccountWelcome(raw: string | null): AccountWelcome | null {
    if (!raw) return null;
    try {
        const value = JSON.parse(raw) as Partial<AccountWelcome>;
        if (typeof value.created !== "boolean") return null;
        const claimed = Number(value.claimedOrders);
        return { created: value.created, claimedOrders: Number.isFinite(claimed) && claimed > 0 ? Math.trunc(claimed) : 0 };
    } catch {
        return null;
    }
}

/** The mobile the code goes to by default: the recipient's (or contact) number, normalised when it parses. */
export function defaultVerificationPhone(recipientPhone: string, normalize: (raw: string) => string | null): string {
    return normalize(recipientPhone) ?? recipientPhone.trim();
}
