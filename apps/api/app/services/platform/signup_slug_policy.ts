import db from "@adonisjs/lucid/services/db";

import { toLatinDigits } from "#services/messaging/phone";
import { shopDomainSuffix } from "#services/platform/domain_suffixes";
import { isAllDigitSlug, isReservedSlug } from "#services/platform/reserved_slugs";
import { signupConfig } from "#services/platform/signup_config";

/**
 * The slug rules of self-serve signup (PLAN P8.3, design 05 §3.2 E2). Stricter than the console's
 * (2–40, operators may override anything): 3–30 characters, no platform label, no big Iranian brand,
 * bank, PSP, carrier or government name, no punycode, no run of four digits (phone numbers, years).
 * Slugs are public DNS labels, so "taken" is no secret and the check always answers.
 */
export const SIGNUP_SLUG_MIN = 3;
export const SIGNUP_SLUG_MAX = 30;
export const SIGNUP_SLUG_SUGGESTIONS = 3;

const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DIGIT_RUN = /\d{4,}/;

/**
 * Anti-impersonation list (owner fallback, PLAN §6 #16: a code list, extended per deployment by
 * `SIGNUP_BLOCKED_SLUGS`). A label is blocked when any dash-separated part equals an entry; entries
 * of six letters or more are also blocked anywhere inside the label (`digikalashop`). Shorter ones
 * are not, so «sepahan» or «samane» stay free. The console can still provision any of them.
 */
export const BLOCKED_SIGNUP_SLUGS: readonly string[] = [
    /** Marketplaces, classifieds, messengers and big consumer brands. */
    "digikala",
    "digistyle",
    "snapp",
    "snappfood",
    "snappmarket",
    "tapsi",
    "divar",
    "sheypoor",
    "torob",
    "basalam",
    "okala",
    "emalls",
    "banimode",
    "aparat",
    "filimo",
    "namava",
    "cafebazaar",
    "myket",
    "rubika",
    "eitaa",
    "bale",
    "soroush",
    /** Payment providers and the card network. */
    "zarinpal",
    "shaparak",
    "idpay",
    "zibal",
    "nextpay",
    "payir",
    "asanpardakht",
    "sadad",
    "behpardakht",
    "shetab",
    /**
     * Banks. Names that are also everyday words (tejarat «trade», saderat «export», ayandeh
     * «future», pasargad, parsian…) are listed with their `bank` prefix only, and the bare
     * `bank` part blocks `mellat-bank` and `bank-tejarat` alike.
     */
    "bank",
    "bmi",
    "cbi",
    "mellat",
    "melli",
    "saman",
    "sepah",
    "bankmellat",
    "bankmelli",
    "banksaman",
    "banksepah",
    "banktejarat",
    "banksaderat",
    "bankkeshavarzi",
    "bankmaskan",
    "bankrefah",
    "bankpasargad",
    "bankparsian",
    "bankayandeh",
    "bankresalat",
    "blubank",
    "postbank",
    /** Mobile operators, the post and carriers. */
    "irancell",
    "mtnirancell",
    "mci",
    "hamrahaval",
    "rightel",
    "tci",
    "post",
    "tipax",
    /** Government and official. */
    "gov",
    "dolat",
    "majlis",
    "police",
    "adliran",
    "tax",
    "enamad",
    "samandehi",
    /** The platform's own name. */
    "raayti",
];

/** Why a slug cannot be had. `taken` is the only answer that needs the database. */
export type SignupSlugReason = "invalid" | "too_short" | "too_long" | "reserved" | "blocked" | "taken";

export interface SignupSlugVerdict {
    /** The normalised slug the rules were checked against (what the form should show). */
    slug: string;
    reason: Exclude<SignupSlugReason, "taken"> | null;
}

export interface SignupSlugAvailability {
    slug: string;
    available: boolean;
    reason: SignupSlugReason | null;
    /** Up to three free alternatives that pass every rule; empty when the slug is available. */
    suggestions: string[];
}

/** Which of the given slugs a tenant already holds, as a slug or as its subdomain. */
export type TakenLookup = (slugs: string[]) => Promise<Set<string>>;

export interface SlugPolicyOptions {
    /** Extra blocked labels; defaults to `SIGNUP_BLOCKED_SLUGS`. */
    extraBlocked?: readonly string[];
    /** Defaults to a `postgres_admin` lookup over `tenants` and `tenant_domains`. */
    takenAmong?: TakenLookup;
}

/**
 * What a visitor meant, as a DNS label: trimmed, Persian / Arabic digits to ASCII, lowercased,
 * spaces, underscores and dots to dashes, runs of dashes collapsed, edge dashes dropped. Anything
 * else (Persian letters, symbols) is kept so the format rule can refuse it.
 */
export function normalizeSignupSlug(raw: string): string {
    return toLatinDigits(raw.trim())
        .toLowerCase()
        .replace(/[\s_.]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "");
}

function isBlocked(slug: string, extraBlocked: readonly string[]): boolean {
    const parts = slug.split("-");
    for (const entry of [...BLOCKED_SIGNUP_SLUGS, ...extraBlocked]) {
        if (entry === slug || parts.includes(entry)) return true;
        if (entry.length >= 6 && slug.includes(entry)) return true;
    }
    return DIGIT_RUN.test(slug);
}

/** The rule a slug breaks, checked in the order the form explains them, or null. */
function ruleViolation(slug: string, extraBlocked: readonly string[]): SignupSlugVerdict["reason"] {
    if (!/^[a-z0-9-]+$/.test(slug)) return "invalid";
    if (slug.length < SIGNUP_SLUG_MIN) return "too_short";
    if (slug.length > SIGNUP_SLUG_MAX) return "too_long";
    if (!SLUG_FORMAT.test(slug) || isAllDigitSlug(slug)) return "invalid";
    if (isReservedSlug(slug)) return "reserved";
    if (isBlocked(slug, extraBlocked)) return "blocked";
    return null;
}

/**
 * The rules alone, no database. A label typed as punycode (`xn--…`) is blocked before
 * normalisation collapses its dashes into something harmless-looking.
 */
export function evaluateSignupSlug(
    raw: string,
    extraBlocked: readonly string[] = signupConfig().extraBlockedSlugs,
): SignupSlugVerdict {
    const slug = normalizeSignupSlug(raw);
    if (toLatinDigits(raw.trim()).toLowerCase().startsWith("xn--")) return { slug, reason: "blocked" };
    return { slug, reason: ruleViolation(slug, extraBlocked) };
}

/** The base cut so `<base>-<suffix>` fits the length cap, without a trailing dash. */
function fitted(base: string, suffix: string): string {
    const room = SIGNUP_SLUG_MAX - suffix.length - 1;
    return base.slice(0, Math.max(0, room)).replace(/-+$/, "");
}

/** Candidate alternatives in preference order (05 §3.2: `-shop`, `-store`, then numbers). */
export function suggestionCandidates(slug: string): string[] {
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) return [];
    const candidates: string[] = [];
    for (const suffix of ["shop", "store", "online", "1", "2", "3", "4", "5"]) {
        const base = fitted(slug, suffix);
        if (base) candidates.push(`${base}-${suffix}`);
    }
    return [...new Set(candidates)];
}

/** Default {@link TakenLookup}: one `postgres_admin` query over slugs and subdomains, any status. */
export const takenOnPlatform: TakenLookup = async (slugs) => {
    if (slugs.length === 0) return new Set();
    const suffix = shopDomainSuffix();
    const admin = db.connection("postgres_admin");
    const rows = (await admin
        .from("tenants")
        .whereIn("slug", slugs)
        .select("slug as label")
        .union((sub) =>
            sub
                .from("tenant_domains")
                .whereIn(
                    "domain",
                    slugs.map((slug) => `${slug}.${suffix}`),
                )
                .select(admin.raw("split_part(domain, '.', 1) as label")),
        )) as Array<{ label: string }>;
    return new Set(rows.map((row) => row.label));
};

/**
 * The full E2 answer: the normalised slug, whether it can be had, why not, and up to three free
 * alternatives that pass every rule (one lookup for the slug and all candidates together).
 */
export async function checkSignupSlug(raw: string, options: SlugPolicyOptions = {}): Promise<SignupSlugAvailability> {
    const extraBlocked = options.extraBlocked ?? signupConfig().extraBlockedSlugs;
    const takenAmong = options.takenAmong ?? takenOnPlatform;
    const verdict = evaluateSignupSlug(raw, extraBlocked);
    const candidates = suggestionCandidates(verdict.slug).filter((c) => ruleViolation(c, extraBlocked) === null);
    const lookup = verdict.reason === null ? [verdict.slug, ...candidates] : candidates;
    const taken = await takenAmong(lookup);

    const reason: SignupSlugReason | null = verdict.reason ?? (taken.has(verdict.slug) ? "taken" : null);
    if (reason === null) return { slug: verdict.slug, available: true, reason: null, suggestions: [] };
    return {
        slug: verdict.slug,
        available: false,
        reason,
        suggestions: candidates.filter((c) => !taken.has(c)).slice(0, SIGNUP_SLUG_SUGGESTIONS),
    };
}
