import { toEnglishDigits, toPersianDigits } from "@raayti/shared/digits";

import { adminUrlTemplateFor } from "#/lib/site";

/**
 * The signup flow's shared model (PLAN P9): what the server actions write to the signup cookie, what
 * the `/signup` page reads back to pick a step without JavaScript, and what the island renders. Pure
 * functions only, so the action, the page and the island agree, and `flow.test.ts` covers them.
 */

/** Where a visitor can arrive from (`/signup?ref=`): the site's CTAs and the dashboard's sign-in page. The API keeps the same list. */
export const SIGNUP_REFS = ["hero", "header", "menu", "footer", "final", "faq", "contact", "notFound", "login"] as const;
export type SignupRef = (typeof SIGNUP_REFS)[number];

export function readSignupRef(value: unknown): SignupRef | null {
    return typeof value === "string" && (SIGNUP_REFS as readonly string[]).includes(value) ? (value as SignupRef) : null;
}

/**
 * What a shop can say it sells: the API's `shop_kind` values, in the order the tiles are shown. Each
 * has its pack in `src/content/shop-kinds.json` (label, categories, four products), which the API's
 * sample seeder is built from too; `shop-kinds.test.ts` fails when the lists drift.
 */
export const SHOP_KINDS = ["fashion", "digital", "beauty", "home", "food", "jewellery", "handicraft", "other"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** A `shop_kind` value from a form or the cookie; anything that is not a kind (the skip button's empty value) is `null`. */
export function readShopKind(value: unknown): ShopKind | null {
    return typeof value === "string" && (SHOP_KINDS as readonly string[]).includes(value) ? (value as ShopKind) : null;
}

/** The UTM keys E5 accepts (`apps/api/app/validators/signup/signup_validator.ts`), each ≤ 64 characters. */
export const UTM_KEYS = ["source", "medium", "campaign", "term", "content"] as const;
export type Utm = Partial<Record<(typeof UTM_KEYS)[number], string>>;

/** The `utm_*` values worth keeping from a query or a form, or `null` when none is set. */
export function readUtm(get: (name: string) => unknown): Utm | null {
    const utm: Utm = {};
    for (const key of UTM_KEYS) {
        const value = get(`utm_${key}`);
        if (typeof value !== "string") continue;
        const trimmed = value.trim().slice(0, 64);
        if (trimmed && /^[\p{L}\p{N}._\-+ ]+$/u.test(trimmed)) utm[key] = trimmed;
    }
    return Object.keys(utm).length > 0 ? utm : null;
}

/** A shop the verified phone already owns: its name, slug and admin page (E4 `existing_shops`). */
export interface ShopLink {
    slug: string;
    name: string;
    adminUrl: string;
}

/**
 * The signup cookie's content: the httpOnly, `SameSite=Strict` state of one visitor's flow on the
 * marketing host. Only the server reads or writes it.
 *
 * - `phone`, `sentAt` (ms), `ref`, `utm`: written when the code is sent.
 * - `token` (the `svt_` verification token) and `key` (the `Idempotency-Key`, minted together with
 *   the token, one per verification, so the no-JS path has one and two tabs replay one shop).
 * - `shops` / `cap`: the shops the phone owns (after E4, or E5's `E_VERIFICATION_USED` /
 *   `E_SIGNUP_SHOP_CAP`); `cap` set means a new shop is refused.
 * - `used`: the token is spent, so the shops are reached by signing in, not by `POST /signup/enter`.
 * - `fresh`: the visitor chose «ساخت فروشگاه تازه» over the shops they have.
 * - `kind`: what the shop sells; missing means not asked yet, `null` means the visitor skipped it.
 * - `editing`: the visitor went back to correct the number; its code may still be good.
 * - `until` (ms): when the token expires, so rewriting the cookie never makes it outlive the token.
 */
export interface SignupFlow {
    phone: string;
    sentAt: number;
    ref: SignupRef | null;
    utm: Utm | null;
    token?: string;
    key?: string;
    shops?: ShopLink[];
    cap?: number;
    used?: boolean;
    fresh?: boolean;
    kind?: ShopKind | null;
    editing?: boolean;
    until?: number;
}

/** The cookie's name: `__Host-` on an https origin (production), where the prefix's rules can hold. */
export function signupCookieName(secure: boolean): string {
    return secure ? "__Host-raayti_signup" : "raayti_signup";
}

/** The no-JS flash cookie: a failed submit's typed values, for one minute. */
export const SIGNUP_FLASH_COOKIE = "mk_signup_flash";

/** The signup cookie's lifetime: the `svt_` token's 20 minutes. */
export const SIGNUP_COOKIE_SECONDS = 20 * 60;

const PHONE = /^09\d{9}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOKEN = /^svt_[A-Za-z0-9_-]{8,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeFlow(flow: SignupFlow): string {
    return JSON.stringify(flow);
}

/**
 * A shop link back from JSON, only in its exact shape; anything else reads as nothing. The stored
 * `adminUrl` is never trusted: the link is rebuilt from the slug with `adminShopUrl`.
 */
function readShop(value: unknown, adminShopUrl: (slug: string) => string): ShopLink | null {
    if (!value || typeof value !== "object") return null;
    const { slug, name } = value as Record<string, unknown>;
    if (typeof slug !== "string" || !SLUG.test(slug) || slug.length > 63) return null;
    if (typeof name !== "string") return null;
    return { slug, name: name.slice(0, 80), adminUrl: adminShopUrl(slug) };
}

/**
 * The cookie read back. Every field is checked again, and each shop's admin link is rebuilt from
 * its slug with `adminShopUrl` (`adminShopUrlFor` with the runtime template and site host), so a
 * hand-edited or tossed cookie can only ever change its own visitor's flow, and never smuggles
 * markup or a foreign link into the page.
 */
export function decodeFlow(raw: string | undefined, adminShopUrl: (slug: string) => string): SignupFlow | null {
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        const value = parsed as Record<string, unknown>;
        if (typeof value.phone !== "string" || !PHONE.test(value.phone)) return null;
        if (typeof value.sentAt !== "number" || !Number.isFinite(value.sentAt)) return null;
        const flow: SignupFlow = {
            phone: value.phone,
            sentAt: value.sentAt,
            ref: readSignupRef(value.ref),
            utm:
                value.utm && typeof value.utm === "object"
                    ? readUtm((name) => (value.utm as Record<string, unknown>)[name.slice(4)])
                    : null,
        };
        if (typeof value.token === "string" && TOKEN.test(value.token) && typeof value.key === "string" && UUID.test(value.key)) {
            flow.token = value.token;
            flow.key = value.key;
        }
        if (Array.isArray(value.shops)) {
            const shops = value.shops
                .map((shop) => readShop(shop, adminShopUrl))
                .filter((shop): shop is ShopLink => shop !== null)
                .slice(0, 10);
            if (shops.length > 0) flow.shops = shops;
        }
        if (typeof value.cap === "number" && Number.isInteger(value.cap) && value.cap > 0) flow.cap = value.cap;
        if (value.used === true) flow.used = true;
        if (value.fresh === true) flow.fresh = true;
        if (value.editing === true) flow.editing = true;
        if (value.kind === null || readShopKind(value.kind)) flow.kind = readShopKind(value.kind);
        if (typeof value.until === "number" && Number.isFinite(value.until)) flow.until = value.until;
        return flow;
    } catch {
        return null;
    }
}

/**
 * The refusals the page has copy for: the API's `E_*` codes (`apps/api/AGENTS.md`, self-serve
 * signup) plus the page's own: `E_SHOP_NAME_INVALID` (checked before any call), `E_SLUG_CONFIRM` (not
 * a refusal: a no-JS submit left the address empty, so one was made from the name to look at),
 * `E_HANDOFF` (the shop exists but its handoff link did not check out), `E_ENTER_FAILED` (the same for
 * a shop the phone already owns) and `E_DOWN` (the API did not answer, timed out or failed).
 * Anything else the API says is `E_GENERIC`.
 */
export const SIGNUP_ERROR_CODES = [
    "E_PHONE_INVALID",
    "E_SIGNUP_OTP_RATE_LIMITED",
    "E_SIGNUP_RATE_LIMITED",
    "E_INVALID_OTP",
    "E_OTP_LOCKED",
    "E_SIGNUP_PAUSED",
    "E_SIGNUP_SMS_UNAVAILABLE",
    "E_VERIFICATION_EXPIRED",
    "E_VERIFICATION_USED",
    "E_SLUG_TAKEN",
    "E_SLUG_RESERVED",
    "E_SLUG_BLOCKED",
    "E_SLUG_INVALID",
    "E_SLUG_CONFIRM",
    "E_SHOP_NAME_INVALID",
    "E_SIGNUP_IN_PROGRESS",
    "E_SIGNUP_SHOP_CAP",
    "E_HANDOFF",
    "E_ENTER_FAILED",
    "E_GENERIC",
    "E_DOWN",
] as const;
export type SignupErrorCode = (typeof SIGNUP_ERROR_CODES)[number];

export function readSignupErrorCode(value: unknown): SignupErrorCode | null {
    return typeof value === "string" && (SIGNUP_ERROR_CODES as readonly string[]).includes(value)
        ? (value as SignupErrorCode)
        : null;
}

/** An API error code as the page's: known ones kept, the rest `E_GENERIC`. */
export function pageErrorCode(code: unknown): SignupErrorCode {
    return readSignupErrorCode(code) ?? "E_GENERIC";
}

/** Which field an error belongs to, for `aria-invalid` and the line under that field; `null` is form-level. */
export function errorField(code: SignupErrorCode): "phone" | "code" | "shopName" | "slug" | null {
    if (code === "E_PHONE_INVALID") return "phone";
    if (code === "E_INVALID_OTP") return "code";
    if (code === "E_SHOP_NAME_INVALID") return "shopName";
    if (code.startsWith("E_SLUG_")) return "slug";
    return null;
}

/** A refusal as the page shows it: the code, plus the wait (seconds) or the shop cap it names. */
export interface SignupError {
    code: SignupErrorCode;
    wait?: number;
    limit?: number;
}

/**
 * The steps and result screens. `building` and `entering` exist only with JavaScript; without it the
 * action redirects straight to the admin. `existing.direct` is false once the token is spent: the
 * shops then link to the sign-in page instead of being entered in one tap.
 */
export type SignupView =
    | { step: "phone"; phone?: string }
    | { step: "code"; masked: string; sentAt: number }
    | { step: "existing"; shops: ShopLink[]; capped: boolean; direct: boolean }
    | { step: "kind" }
    | {
          step: "shop";
          kind: ShopKind | null;
          shopName?: string;
          slug?: string;
          suggestions?: string[];
          /** Whether to start with sample products; absent means not answered yet (the switch starts on). */
          samples?: boolean;
      }
    | { step: "building"; shopName: string; handoffUrl: string }
    | { step: "entering"; shopName: string; handoffUrl: string }
    | { step: "ready"; slug: string; loginUrl: string }
    | { step: "paused" };

export interface SignupState {
    view: SignupView;
    error?: SignupError;
    /** Bumped by every action answer, so the island can tell a fresh answer (focus, announce) from a re-render. */
    n?: number;
    /**
     * The server's clock (ms) when it answered. The code's age is `now - sentAt`, both from the
     * server, so a phone whose own clock is minutes off still counts down from the right second.
     */
    now?: number;
}

/** `۰۹۱۲****۵۶۷`: the number the code went to, as the API masks it, in Persian digits. */
export function maskPhone(phone: string): string {
    return toPersianDigits(`${phone.slice(0, 4)}****${phone.slice(-3)}`);
}

/** The step a returning visitor is on, from the cookie alone (the no-JS PRG flow). */
export function viewForFlow(flow: SignupFlow | null): SignupView {
    if (!flow) return { step: "phone" };
    if (flow.editing) return { step: "phone", phone: flow.phone };
    if (!flow.token) return { step: "code", masked: maskPhone(flow.phone), sentAt: flow.sentAt };
    if (flow.shops && flow.shops.length > 0 && (!flow.fresh || flow.cap)) {
        return { step: "existing", shops: flow.shops, capped: Boolean(flow.cap), direct: !flow.used };
    }
    return flow.kind === undefined ? { step: "kind" } : { step: "shop", kind: flow.kind };
}

/** The admin URL template in force: `ADMIN_URL_TEMPLATE` when it is set, else `adminUrlTemplateFor`. */
function adminTemplateOf(template: string | undefined, siteHost: string): string {
    return template?.trim() || adminUrlTemplateFor(siteHost);
}

/**
 * A shop's admin page, from the same template the API uses (`ADMIN_URL_TEMPLATE`, `{slug}`
 * replaced; dev and spin point it at the local admin host), or else `adminUrlTemplateFor`:
 * `dashboard.<site host>/<slug>` over https, the layout production and staging share.
 */
export function adminShopUrlFor(slug: string, template: string | undefined, siteHost: string): string {
    return adminTemplateOf(template, siteHost).replace("{slug}", slug).replace(/\/+$/, "");
}

/**
 * The one admin origin (`docs/multi-workspace.md` §2.1): the origin of the admin template, which
 * every shop shares. Account-level pages (sign-in, the signup handoff) live at its root. A template
 * that does not parse falls back to the production layout's origin, never to anything else.
 */
export function adminOriginFor(template: string | undefined, siteHost: string): string {
    const shop = adminShopUrlFor("x", template, siteHost);
    try {
        return new URL(shop).origin;
    } catch {
        return new URL(adminShopUrlFor("x", undefined, siteHost)).origin;
    }
}

/**
 * The admin sign-in page that lands on one shop: `<admin origin>/login?next=/<slug>` (the admin
 * accepts a same-origin path as `next` and re-checks the membership), with `from=signup` when the
 * handoff could not sign the new owner in.
 */
export function adminLoginUrl(adminOrigin: string, slug: string, fromSignup = false): string {
    const next = `next=${encodeURIComponent(`/${slug}`)}`;
    return `${adminOrigin}/login?${fromSignup ? "from=signup&" : ""}${next}`;
}

/**
 * Whether E5's `handoff_url` is exactly `<admin origin>/api/signup-handoff?code=sgh_…`: the admin's
 * own origin, that exact root-level path, one `code` query value, no credentials and no fragment.
 * The code binds the shop, so origin and path are the whole check; a foreign origin with the right
 * path, or the right origin with any other path, is never followed (no open redirect through the
 * API's answer).
 */
export function isHandoffUrl(value: unknown, adminOrigin: string): value is string {
    if (typeof value !== "string") return false;
    let url: URL;
    let origin: string;
    try {
        url = new URL(value);
        origin = new URL(adminOrigin).origin;
    } catch {
        return false;
    }
    if (url.origin !== origin || url.username || url.password || url.hash) return false;
    if (url.pathname !== "/api/signup-handoff") return false;
    const keys = [...url.searchParams.keys()];
    return keys.length === 1 && keys[0] === "code" && /^sgh_[A-Za-z0-9_-]{16,200}$/.test(url.searchParams.get("code") ?? "");
}

/** An E4 / E5 `existing_shops` entry as a link to its admin page, rebuilt from the slug (the API's URL is ignored). */
export function shopLinkFrom(value: unknown, template: string | undefined, siteHost: string): ShopLink | null {
    if (!value || typeof value !== "object") return null;
    const { slug, name } = value as Record<string, unknown>;
    if (typeof slug !== "string" || !SLUG.test(slug) || slug.length > 63) return null;
    return {
        slug,
        name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : slug,
        adminUrl: adminShopUrlFor(slug, template, siteHost),
    };
}

/** A typed code as the API wants it: Persian or Arabic digits to Latin, everything that is not a digit dropped. */
export function normaliseCode(value: string | null): string {
    return toEnglishDigits(value ?? "").replace(/\D/g, "");
}

/** What the visitor types in the address field, tidied the way the API normalises it, so the preview matches. */
export function normaliseSlugInput(value: string): string {
    /** Only the start is trimmed: a space just typed at the end is the dash before the next word. */
    return toEnglishDigits(value)
        .trimStart()
        .toLowerCase()
        .replace(/[\s_.]+/g, "-")
        .replace(/-{2,}/g, "-")
        .slice(0, 100);
}

/** The wait templates, from the `signup.wait` strings. */
export interface WaitStrings {
    seconds: string;
    minutes: string;
    hours: string;
    soon: string;
}

/** `retry_after` seconds as «۱۵ دقیقهٔ دیگر» (rounded up to the unit), or «کمی بعد» without one. */
export function formatWait(seconds: number | undefined, strings: WaitStrings): string {
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return strings.soon;
    if (seconds < 60) return strings.seconds.replace("{n}", toPersianDigits(Math.ceil(seconds)));
    if (seconds < 3600) return strings.minutes.replace("{n}", toPersianDigits(Math.ceil(seconds / 60)));
    return strings.hours.replace("{n}", toPersianDigits(Math.ceil(seconds / 3600)));
}

/** The digits in a code (`apps/api`'s `SIGNUP_OTP_DIGITS`): the field submits itself when they are all there. */
export const CODE_LENGTH = 5;

/** The query a no-JS submit lands on after a refusal: `/signup?e=CODE&w=…&l=…`. */
export function errorSearch(error: SignupError | undefined): Record<string, string> | undefined {
    if (!error) return undefined;
    const search: Record<string, string> = { e: error.code };
    if (error.wait) search.w = String(Math.ceil(error.wait));
    if (error.limit) search.l = String(error.limit);
    return search;
}

/** That query read back; numbers only in a sane range. */
export function readErrorSearch(get: (name: string) => string | undefined): SignupError | undefined {
    const code = readSignupErrorCode(get("e"));
    if (!code) return undefined;
    const error: SignupError = { code };
    const wait = Number(get("w"));
    if (Number.isInteger(wait) && wait > 0 && wait <= 7 * 86400) error.wait = wait;
    const limit = Number(get("l"));
    if (Number.isInteger(limit) && limit > 0 && limit <= 100) error.limit = limit;
    return error;
}

/** The flash cookie's values: the typed number, or the shop name, address, the samples choice and the API's suggestions. */
export interface SignupFlash {
    phone?: string;
    shopName?: string;
    slug?: string;
    suggestions?: string[];
    samples?: boolean;
}

export function encodeFlash(flash: SignupFlash): string | null {
    const value: SignupFlash = {};
    if (flash.phone) value.phone = flash.phone.slice(0, 32);
    if (flash.shopName) value.shopName = flash.shopName.slice(0, 60);
    if (flash.slug) value.slug = flash.slug.slice(0, 100);
    if (flash.suggestions?.length) value.suggestions = flash.suggestions.filter((s) => SLUG.test(s)).slice(0, 3);
    if (flash.samples !== undefined) value.samples = flash.samples;
    return Object.keys(value).length > 0 ? JSON.stringify(value) : null;
}

export function decodeFlash(raw: string | undefined): SignupFlash {
    if (!raw) return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return {};
        const { phone, shopName, slug, suggestions, samples } = parsed as Record<string, unknown>;
        const flash: SignupFlash = {};
        if (typeof phone === "string") flash.phone = phone.slice(0, 32);
        if (typeof shopName === "string") flash.shopName = shopName.slice(0, 60);
        if (typeof slug === "string") flash.slug = slug.slice(0, 100);
        if (Array.isArray(suggestions)) {
            flash.suggestions = suggestions.filter((s): s is string => typeof s === "string" && SLUG.test(s)).slice(0, 3);
        }
        if (typeof samples === "boolean") flash.samples = samples;
        return flash;
    } catch {
        return {};
    }
}

/** The slug suggestions in an E2 answer or an E5 `E_SLUG_*` refusal, valid labels only. */
export function readSuggestions(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string" && SLUG.test(s)).slice(0, 3) : [];
}

/** The E2 `reason` words. */
export const SLUG_REASONS = ["invalid", "too_short", "too_long", "reserved", "blocked", "taken"] as const;
export type SlugReason = (typeof SLUG_REASONS)[number];

/** E2's answer as the island renders it. */
export interface SlugVerdict {
    slug: string;
    available: boolean;
    reason: SlugReason | null;
    suggestions: string[];
}

export function readSlugVerdict(value: unknown): SlugVerdict | null {
    if (!value || typeof value !== "object") return null;
    const { slug, available, reason, suggestions } = value as Record<string, unknown>;
    if (typeof slug !== "string" || typeof available !== "boolean") return null;
    return {
        slug: slug.slice(0, 100),
        available,
        reason:
            typeof reason === "string" && (SLUG_REASONS as readonly string[]).includes(reason) ? (reason as SlugReason) : null,
        suggestions: readSuggestions(suggestions),
    };
}

/**
 * The view `/signup` opens on, from what a request carries: the signup cookie (the step), a no-JS
 * submit's `?e=` refusal (and `?s=` with `E_HANDOFF`), and the flash cookie's typed values.
 */
export function initialView(input: {
    flow: SignupFlow | null;
    error: SignupError | undefined;
    flash: SignupFlash;
    readySlug: string | undefined;
    adminOrigin: string;
}): SignupView {
    const { flow, error, flash, readySlug } = input;
    if (error?.code === "E_SIGNUP_PAUSED") return { step: "paused" };
    if (error?.code === "E_HANDOFF" && readySlug && SLUG.test(readySlug) && readySlug.length <= 63) {
        return { step: "ready", slug: readySlug, loginUrl: adminLoginUrl(input.adminOrigin, readySlug, true) };
    }
    const view = viewForFlow(flow);
    if (view.step === "phone") return flash.phone ? { step: "phone", phone: flash.phone } : view;
    if (view.step === "shop") {
        const { shopName, slug, suggestions, samples } = flash;
        return { ...view, shopName, slug, suggestions, samples };
    }
    return view;
}
