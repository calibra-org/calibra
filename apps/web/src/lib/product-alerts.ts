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

/**
 * Target prices to offer for a price-drop alert, `percents` below today's price and rounded down to
 * three significant digits so they read like prices (7,110,000 rather than 7,109,991). Major units
 * decide the rounding; the result is in base minor units. Steps too small to differ are left out.
 */
export function suggestedTargets(
    price: number,
    money: MoneyFormatConfig,
    percents: readonly number[] = [10, 20],
): { percent: number; price: number }[] {
    const ratio = money.baseRatio > 0 ? money.baseRatio : 1;
    const major = price / ratio;
    if (major < 1) return [];
    const step = 10 ** Math.max(0, Math.floor(Math.log10(major)) - 2);
    const seen = new Set([price]);
    return percents.flatMap((percent) => {
        const target = majorInputToMinor(String(Math.floor((major * (100 - percent)) / 100 / step) * step), money);
        if (!target || seen.has(target)) return [];
        seen.add(target);
        return [{ percent, price: target }];
    });
}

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
