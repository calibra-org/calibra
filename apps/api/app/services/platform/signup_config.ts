import { normalizeIranianMobile } from "#services/messaging/phone";
import env from "#start/env";

/**
 * Self-serve signup settings, read from env on every call so a test (or an operator restart) sees
 * the current value. Every default is the safe one: signup is `closed` until an operator sets
 * `SIGNUP_MODE`, and the staging test phones are ignored outside `RAAYTI_ENV=staging`.
 */
export const SIGNUP_MODES = ["closed", "review", "open"] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

export const SIGNUP_DEFAULTS = {
    mode: "closed" as SignupMode,
    trialDays: 14,
    accountMaxShops: 5,
    accountShopCooldownDays: 30,
    smsHourlyCap: 300,
};

/** The places on raayti.com that lead to /signup (`?ref=`), as the site spells them. */
export const SIGNUP_REFS = ["hero", "header", "menu", "footer", "final", "faq", "contact", "notFound", "login"] as const;
export type SignupRef = (typeof SIGNUP_REFS)[number];

/** The place a visitor started from, whatever its case; anything the site does not send is null. */
export function signupRef(ref: string | null | undefined): SignupRef | null {
    const value = ref?.trim().toLowerCase();
    return SIGNUP_REFS.find((known) => known.toLowerCase() === value) ?? null;
}

export interface SignupConfig {
    mode: SignupMode;
    trialDays: number;
    /** Default cap on shops one account creates (`ACCOUNT_MAX_SHOPS`); `accounts.max_shops` overrides it per account. */
    accountMaxShops: number;
    /** Days an archived shop keeps counting against its creator's cap (`ACCOUNT_SHOP_COOLDOWN_DAYS`). */
    accountShopCooldownDays: number;
    smsHourlyCap: number;
    /** Labels added to the code's blocked list by `SIGNUP_BLOCKED_SLUGS`, lowercased. */
    extraBlockedSlugs: string[];
    /** Normalised phone → fixed 5-digit code. Always empty unless `RAAYTI_ENV=staging`. */
    testPhones: ReadonlyMap<string, string>;
}

/** `production` unless the deployment says `staging` (`NODE_ENV` is `production` on both). */
export function raaytiEnvironment(): "production" | "staging" {
    return env.get("RAAYTI_ENV") ?? "production";
}

/** Splits a comma list, trimming and lowercasing each entry and dropping empties. */
export function parseSlugList(raw: string | undefined | null): string[] {
    if (!raw) return [];
    return raw
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry.length > 0);
}

/**
 * Parses `SIGNUP_TEST_PHONES` (`09120000001:11111,+989120000002:22222`). An entry whose phone is not
 * an Iranian mobile or whose code is not exactly 5 digits is ignored, never half-applied.
 */
export function parseTestPhones(raw: string | undefined | null): Map<string, string> {
    const phones = new Map<string, string>();
    if (!raw) return phones;
    for (const entry of raw.split(",")) {
        const [phonePart, codePart] = entry.split(":").map((part) => part?.trim() ?? "");
        const phone = normalizeIranianMobile(phonePart);
        if (phone && /^\d{5}$/.test(codePart ?? "")) phones.set(phone, codePart as string);
    }
    return phones;
}

function positive(value: number | undefined, fallback: number): number {
    return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function nonNegative(value: number | undefined, fallback: number): number {
    return value !== undefined && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/**
 * The fixed 6-digit code of a staging test phone for staff sign-in, re-auth and phone change: its signup
 * code with a zero in front (`11111` signs up, `011111` signs in), so every staff code stays 6 digits.
 * `null` for any other phone, and always outside `RAAYTI_ENV=staging`.
 */
export function staffTestCode(phone: string): string | null {
    return signupConfig().testPhones.get(phone)?.padStart(6, "0") ?? null;
}

export function signupConfig(): SignupConfig {
    return {
        mode: env.get("SIGNUP_MODE") ?? SIGNUP_DEFAULTS.mode,
        trialDays: positive(env.get("SIGNUP_TRIAL_DAYS"), SIGNUP_DEFAULTS.trialDays),
        accountMaxShops: nonNegative(env.get("ACCOUNT_MAX_SHOPS"), SIGNUP_DEFAULTS.accountMaxShops),
        accountShopCooldownDays: nonNegative(env.get("ACCOUNT_SHOP_COOLDOWN_DAYS"), SIGNUP_DEFAULTS.accountShopCooldownDays),
        smsHourlyCap: positive(env.get("SIGNUP_SMS_HOURLY_CAP"), SIGNUP_DEFAULTS.smsHourlyCap),
        extraBlockedSlugs: parseSlugList(env.get("SIGNUP_BLOCKED_SLUGS")),
        testPhones: raaytiEnvironment() === "staging" ? parseTestPhones(env.get("SIGNUP_TEST_PHONES")) : new Map(),
    };
}
