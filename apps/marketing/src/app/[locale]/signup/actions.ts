"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { termsVersion } from "#/content/legal";
import { apiBase, clientHeaders } from "#/lib/api-origin";
import { normalizeIranianMobile } from "#/lib/phone";
import { routes } from "#/lib/routes";
import {
    SIGNUP_COOKIE_SECONDS,
    SIGNUP_FLASH_COOKIE,
    type ShopLink,
    type SignupError,
    type SignupErrorCode,
    type SignupFlash,
    type SignupFlow,
    type SignupState,
    type SlugVerdict,
    adminLoginUrl,
    adminOriginFor,
    adminShopUrlFor,
    decodeFlow,
    encodeFlash,
    encodeFlow,
    errorSearch,
    isHandoffUrl,
    maskPhone,
    normaliseCode,
    pageErrorCode,
    readSignupRef,
    readSlugVerdict,
    readSuggestions,
    readUtm,
    shopLinkFrom,
    signupCookieName,
    viewForFlow,
} from "#/lib/signup/flow";
import { signupOpen, siteUrl } from "#/lib/site";

/** How long an action waits for the API; E5 provisions a whole shop, so it gets longer. */
const API_TIMEOUT_MS = 8000;
const CREATE_TIMEOUT_MS = 20000;

/** What a submit asks for: the submitter's `intent` value. */
type SignupIntent = "phone" | "resend" | "edit" | "verify" | "new" | "create" | "restart";

/** The cookie is `Secure` (and `__Host-`) whenever the site is served over https, which production is. */
const secure = siteUrl.protocol === "https:";
const COOKIE = signupCookieName(secure);
const siteHost = siteUrl.host;

/** `ADMIN_URL_TEMPLATE`: runtime-only, the same template the API uses for admin links (dev and spin). */
const adminTemplate = () => process.env.ADMIN_URL_TEMPLATE;

/** A shop's admin page from its slug: the only source of the shop links the flow renders. */
const shopAdminUrl = (slug: string) => adminShopUrlFor(slug, adminTemplate(), siteHost);

/** The current time in ms. Server actions run per request, never in a render, so the clock is safe here. */
function now(): number {
    // oxlint-disable-next-line raayti/no-render-clock -- a server action, run per request; never part of a prerendered shell
    return Date.now();
}

/** A form value as a trimmed string, or `null` when absent or empty. */
function field(form: FormData, name: string): string | null {
    const value = form.get(name);
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

interface ApiAnswer {
    status: number;
    data: Record<string, unknown> | null;
    error: Record<string, unknown> | null;
}

/** Calls a signup endpoint; `null` when the API is unset, unreachable or too slow. Never throws. */
async function call(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown; headers?: Record<string, string>; timeout?: number },
): Promise<ApiAnswer | null> {
    const base = apiBase();
    if (!base) return null;
    try {
        const response = await fetch(`${base}/api/v1/signup${path}`, {
            method: init.method,
            headers: {
                accept: "application/json",
                "accept-language": "fa",
                ...(init.body === undefined ? {} : { "content-type": "application/json" }),
                ...clientHeaders(await headers()),
                ...init.headers,
            },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            cache: "no-store",
            signal: AbortSignal.timeout(init.timeout ?? API_TIMEOUT_MS),
        });
        const json = (await response.json().catch(() => null)) as {
            data?: Record<string, unknown>;
            errors?: Record<string, unknown>[];
        } | null;
        return { status: response.status, data: json?.data ?? null, error: json?.errors?.[0] ?? null };
    } catch {
        return null;
    }
}

/**
 * A refusal with no signup code: a 429 is the rate limit, a validation answer on `shop_name` is the
 * name, any other 4xx is `E_GENERIC` (retrying the same input would fail the same way), and a 5xx is
 * `E_DOWN`.
 */
function uncodedRefusal(answer: ApiAnswer): SignupErrorCode {
    if (answer.status === 429) return "E_SIGNUP_RATE_LIMITED";
    if (answer.status >= 500) return "E_DOWN";
    if (answer.error?.field === "shop_name") return "E_SHOP_NAME_INVALID";
    return "E_GENERIC";
}

/**
 * A refusal as the page's error. A missing answer or a 5xx without a signup code is `E_DOWN`
 * («بعداً دوباره امتحان کنید»); a known code keeps its `retry_after` and `limit`.
 */
function refusal(answer: ApiAnswer | null): SignupError {
    if (!answer) return { code: "E_DOWN" };
    const raw = answer.error?.code;
    if (typeof raw !== "string") return { code: uncodedRefusal(answer) };
    const error: SignupError = { code: pageErrorCode(raw) };
    const wait = Number(answer.error?.retry_after);
    if (Number.isFinite(wait) && wait > 0) error.wait = Math.ceil(wait);
    const limit = Number(answer.error?.limit);
    if (Number.isInteger(limit) && limit > 0) error.limit = limit;
    return error;
}

async function readFlow(): Promise<SignupFlow | null> {
    return decodeFlow((await cookies()).get(COOKIE)?.value, shopAdminUrl);
}

/** Writes the signup cookie: httpOnly, `SameSite=Strict`, host-only, `Path=/`, at most the token's 20 minutes. */
async function writeFlow(flow: SignupFlow, maxAge = SIGNUP_COOKIE_SECONDS) {
    (await cookies()).set(COOKIE, encodeFlow(flow), {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: Math.max(1, Math.min(SIGNUP_COOKIE_SECONDS, Math.floor(maxAge))),
    });
}

async function clearFlow() {
    (await cookies()).delete({ name: COOKIE, path: "/", secure, httpOnly: true, sameSite: "strict" });
}

/** After a refused no-JS submit, the typed values ride to the page for one minute, never in the address. */
async function keepValues(flash: SignupFlash) {
    const value = encodeFlash(flash);
    if (!value) return;
    (await cookies()).set(SIGNUP_FLASH_COOKIE, value, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 60 });
}

/** The phone's shops from an E4 answer or an E5 refusal's `existing_shops`, as checked links. */
function shopsFrom(value: unknown): ShopLink[] {
    if (!Array.isArray(value)) return [];
    return value
        .map((shop) => shopLinkFrom(shop, adminTemplate(), siteHost))
        .filter((shop): shop is ShopLink => shop !== null)
        .slice(0, 10);
}

/** The outcome of one intent: the state to show, the values to keep for a no-JS round trip, or an external redirect. */
interface Outcome {
    state: SignupState;
    flash?: SignupFlash;
    /** E5's checked handoff URL: the no-JS submit is redirected to it, the island assigns it after the building screen. */
    handoff?: string;
}

const paused = (): Outcome => ({ state: { view: { step: "paused" }, error: { code: "E_SIGNUP_PAUSED" } } });

/** E3: send (or resend) a code. A first send starts the flow; the honeypot and the hydration time go along. */
async function sendCode(form: FormData, resend: boolean): Promise<Outcome> {
    const existing = resend ? await readFlow() : null;
    if (resend && !existing) return { state: { view: { step: "phone" }, error: { code: "E_VERIFICATION_EXPIRED" } } };

    const typed = field(form, "phone");
    const phone = existing?.phone ?? normalizeIranianMobile(typed);
    if (!phone)
        return {
            state: { view: { step: "phone", phone: typed ?? undefined }, error: { code: "E_PHONE_INVALID" } },
            flash: { phone: typed ?? undefined },
        };
    if (!resend && field(form, "terms") !== "1") {
        return {
            state: { view: { step: "phone", phone: typed ?? undefined }, error: { code: "E_TERMS_REQUIRED" } },
            flash: { phone: typed ?? undefined },
        };
    }

    const startedAt = Number(field(form, "form_started_at"));
    const answer = await call("/otp", {
        method: "POST",
        body: {
            phone,
            website: resend ? null : (field(form, "website")?.slice(0, 500) ?? null),
            form_started_at: !resend && Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
        },
    });

    if (answer && answer.status >= 200 && answer.status < 300) {
        const flow: SignupFlow = existing
            ? { phone: existing.phone, sentAt: now(), ref: existing.ref, utm: existing.utm }
            : { phone, sentAt: now(), ref: readSignupRef(field(form, "ref")), utm: readUtm((name) => field(form, name)) };
        await writeFlow(flow);
        return { state: { view: { step: "code", masked: maskPhone(phone), sentAt: flow.sentAt } } };
    }

    const error = refusal(answer);
    if (error.code === "E_SIGNUP_PAUSED") return paused();
    if (existing) return { state: { view: viewForFlow(existing), error } };
    return { state: { view: { step: "phone", phone: typed ?? undefined }, error }, flash: { phone: typed ?? undefined } };
}

/** E4: check the code. A good one stores the `svt_` token with a fresh `Idempotency-Key` (one per verification). */
async function verifyCode(form: FormData): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow) return { state: { view: { step: "phone" }, error: { code: "E_VERIFICATION_EXPIRED" } } };
    const codeView = viewForFlow({ ...flow, token: undefined, key: undefined });
    const code = normaliseCode(field(form, "code"));
    if (code.length < 4 || code.length > 8) return { state: { view: codeView, error: { code: "E_INVALID_OTP" } } };

    const answer = await call("/otp/verify", { method: "POST", body: { phone: flow.phone, code } });
    if (!answer || answer.status < 200 || answer.status >= 300) {
        const error = refusal(answer);
        if (error.code === "E_SIGNUP_PAUSED") return paused();
        return { state: { view: codeView, error } };
    }

    const token = answer.data?.verification_token;
    if (typeof token !== "string") return { state: { view: codeView, error: { code: "E_GENERIC" } } };
    const expiresAt = Date.parse(String(answer.data?.expires_at ?? ""));
    const seconds = Number.isFinite(expiresAt) ? (expiresAt - now()) / 1000 : SIGNUP_COOKIE_SECONDS;
    const shops = shopsFrom(answer.data?.existing_shops);
    const next: SignupFlow = { ...flow, token, key: crypto.randomUUID(), shops: shops.length > 0 ? shops : undefined };
    delete next.cap;
    delete next.fresh;
    const stored = decodeFlow(encodeFlow(next), shopAdminUrl);
    if (!stored?.token) return { state: { view: codeView, error: { code: "E_GENERIC" } } };
    await writeFlow(stored, seconds);
    return { state: { view: viewForFlow(stored) } };
}

/** «ساخت فروشگاه تازه» over the phone's existing shops. */
async function chooseNew(): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token) return { state: { view: { step: "phone" }, error: { code: "E_VERIFICATION_EXPIRED" } } };
    if (flow.cap) return { state: { view: viewForFlow(flow), error: { code: "E_SIGNUP_SHOP_CAP", limit: flow.cap } } };
    const next = { ...flow, fresh: true };
    await writeFlow(next);
    return { state: { view: viewForFlow(next) } };
}

/**
 * E5: create the shop with the stored token and key. On 201 the cookie is deleted and the handoff URL
 * is followed only if it is exactly the new shop's own `/api/signup-handoff?code=sgh_…`; otherwise
 * the shop exists and the visitor gets its sign-in link (`E_HANDOFF`).
 */
async function createShop(form: FormData): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token || !flow.key) {
        await clearFlow();
        return { state: { view: { step: "phone" }, error: { code: "E_VERIFICATION_EXPIRED" } } };
    }
    const shopName = (field(form, "shop_name") ?? "").slice(0, 120);
    const slug = (field(form, "slug") ?? "").slice(0, 100);
    const kept = { shopName, slug };
    const shopView = (suggestions?: string[]) => ({ step: "shop" as const, shopName, slug, suggestions });

    /** UTF-16 units, as the API's `minLength(2).maxLength(60)` and the input's `maxLength` count them. */
    if (shopName.length < 2 || shopName.length > 60) {
        return { state: { view: shopView(), error: { code: "E_SHOP_NAME_INVALID" } }, flash: kept };
    }
    if (!slug) return { state: { view: shopView(), error: { code: "E_SLUG_INVALID" } }, flash: kept };

    const answer = await call("", {
        method: "POST",
        headers: { "idempotency-key": flow.key },
        timeout: CREATE_TIMEOUT_MS,
        body: {
            verification_token: flow.token,
            shop_name: shopName,
            slug,
            accept_terms: true,
            terms_version: termsVersion,
            ref: flow.ref,
            utm: flow.utm,
        },
    });

    if (answer && answer.status >= 200 && answer.status < 300) {
        await clearFlow();
        const tenant = answer.data?.tenant as Record<string, unknown> | undefined;
        const created = typeof tenant?.slug === "string" ? tenant.slug : slug;
        const origin = adminOriginFor(adminTemplate(), siteHost);
        const handoff = answer.data?.handoff_url;
        if (isHandoffUrl(handoff, origin)) {
            return { state: { view: { step: "building", shopName, handoffUrl: handoff } }, handoff };
        }
        return {
            state: {
                view: { step: "ready", slug: created, loginUrl: adminLoginUrl(origin, created, true) },
                error: { code: "E_HANDOFF" },
            },
        };
    }

    const error = refusal(answer);
    if (error.code === "E_SIGNUP_PAUSED") return paused();
    if (error.code === "E_VERIFICATION_EXPIRED") {
        await clearFlow();
        return { state: { view: { step: "phone" }, error } };
    }
    if (error.code === "E_VERIFICATION_USED" || error.code === "E_SIGNUP_SHOP_CAP") {
        const shops = shopsFrom(answer?.error?.existing_shops);
        const next: SignupFlow = { ...flow, shops: shops.length > 0 ? shops : flow.shops, cap: error.limit ?? flow.cap ?? 1 };
        await writeFlow(next);
        return { state: { view: viewForFlow(next), error } };
    }
    if (error.code.startsWith("E_SLUG_")) {
        const suggestions = readSuggestions(answer?.error?.suggestions);
        return { state: { view: shopView(suggestions), error }, flash: { ...kept, suggestions } };
    }
    return { state: { view: shopView(), error }, flash: kept };
}

/** «ویرایش شماره» / «شروع دوباره»: the flow is dropped and the number step comes back, the old number in it. */
async function restart(keepPhone: boolean): Promise<Outcome> {
    const flow = await readFlow();
    await clearFlow();
    const phone = keepPhone && flow ? flow.phone : undefined;
    return { state: { view: { step: "phone", phone } }, flash: phone ? { phone } : undefined };
}

async function run(intent: string | null, form: FormData): Promise<Outcome> {
    if (!signupOpen) return paused();
    switch (intent as SignupIntent | null) {
        case "phone":
            return sendCode(form, false);
        case "resend":
            return sendCode(form, true);
        case "verify":
            return verifyCode(form);
        case "new":
            return chooseNew();
        case "create":
            return createShop(form);
        case "edit":
            return restart(true);
        default:
            return restart(false);
    }
}

/**
 * The signup page's one server action (PLAN P9.1). The submitter's `intent` names the step: `phone`
 * (E3), `resend` (E3 again), `verify` (E4), `new` (a new shop next to existing ones), `create` (E5),
 * `edit` and `restart` (drop the flow).
 *
 * Two callers, one action, like the lead form:
 * - With JavaScript the island adds `js=1` and renders the returned state in place (the building
 *   screen, then `location.assign(handoff)`).
 * - Without it the browser posts natively and the action answers with a 303 (post/redirect/get): to
 *   `/signup` (with `?e=…` after a refusal; the step comes from the cookie, typed values from the
 *   one-minute flash cookie), or straight to the checked handoff URL after E5. A refresh never posts.
 */
export async function signupAction(previous: SignupState, form: FormData): Promise<SignupState> {
    const outcome = await run(field(form, "intent"), form);
    const state: SignupState = { ...outcome.state, n: (previous.n ?? 0) + 1 };
    if (field(form, "js") === "1") return state;

    if (outcome.handoff) redirect(outcome.handoff);
    if (outcome.flash) await keepValues(outcome.flash);
    if (outcome.state.view.step === "ready") {
        redirect(routes.signup.generate(undefined, { ...errorSearch(outcome.state.error), s: outcome.state.view.slug }));
    }
    redirect(routes.signup.generate(undefined, errorSearch(outcome.state.error)));
}

/**
 * E2 for the island's live address check (debounced 300 ms there): the API's verdict, or `null` when
 * the API cannot answer, in which case the form says nothing and E5 judges the address on submit.
 */
export async function checkSlug(slug: string): Promise<SlugVerdict | null> {
    if (!signupOpen || typeof slug !== "string") return null;
    const value = slug.trim().slice(0, 100);
    if (!value) return null;
    const answer = await call(`/slug-check?slug=${encodeURIComponent(value)}`, { method: "GET" });
    if (!answer || answer.status !== 200) return null;
    return readSlugVerdict(answer.data);
}
