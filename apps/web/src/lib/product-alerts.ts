import { majorInputToMinor, type MoneyFormatConfig } from "#/lib/format";

export type AlertChannel = "sms" | "email";
export type AlertType = "back_in_stock" | "price_drop";

/** What the alert form knows about the viewer. */
export interface AlertViewer {
    signedIn: boolean;
    /** The account has an email (signed-in shoppers may still type one). */
    email: string | null;
}

export interface AlertFormInput {
    type: AlertType;
    channels: AlertChannel[];
    email: string;
    /** Price-drop target as typed (major units, any digit script); empty = any drop. */
    target: string;
}

export type AlertFormProblem =
    | { field: "channels"; reason: "none" | "signIn" }
    | { field: "email"; reason: "required" | "invalid" }
    | { field: "target"; reason: "invalid" | "notLower" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Check the alert form before it reaches the server and turn the target into Rial minor units.
 * Guests may only use email (an SMS alert needs a phone proven by OTP sign-in → `signIn`); email
 * needs an address unless the account has one; a price-drop target must be below today's price.
 */
export function validateAlertForm(
    input: AlertFormInput,
    viewer: AlertViewer,
    currentPrice: number | null,
    money: MoneyFormatConfig,
): { ok: true; email: string | null; targetPrice: number | null } | { ok: false; problem: AlertFormProblem } {
    if (input.channels.length === 0) return { ok: false, problem: { field: "channels", reason: "none" } };
    if (input.channels.includes("sms") && !viewer.signedIn)
        return { ok: false, problem: { field: "channels", reason: "signIn" } };
    const typed = input.email.trim();
    let email: string | null = null;
    if (input.channels.includes("email")) {
        if (typed === "" && !viewer.email) return { ok: false, problem: { field: "email", reason: "required" } };
        if (typed !== "" && !EMAIL.test(typed)) return { ok: false, problem: { field: "email", reason: "invalid" } };
        email = typed === "" ? null : typed.toLowerCase();
    }
    let targetPrice: number | null = null;
    if (input.type === "price_drop" && input.target.trim() !== "") {
        targetPrice = majorInputToMinor(input.target, money);
        if (targetPrice === null || targetPrice <= 0) return { ok: false, problem: { field: "target", reason: "invalid" } };
        if (currentPrice !== null && targetPrice >= currentPrice) {
            return { ok: false, problem: { field: "target", reason: "notLower" } };
        }
    }
    return { ok: true, email, targetPrice };
}

/**
 * Settle-then-persist for the heart: given what the server holds and what the shopper's last tap
 * says, the one request to send (if any). Tapping on→off→on within the quiet window sends nothing.
 */
export function favoriteIntent(committed: boolean, desired: boolean): "add" | "remove" | null {
    if (committed === desired) return null;
    return desired ? "add" : "remove";
}
