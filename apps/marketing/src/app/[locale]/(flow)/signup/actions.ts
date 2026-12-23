"use server";

import { suggestShopSlug } from "@raayti/shared/shop-slug";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { termsVersion } from "#/content/legal";
import { normalizeIranianMobile } from "#/lib/phone";
import { routes } from "#/lib/routes";
import { callSignup, refusal } from "#/lib/signup/api";
import {
    SIGNUP_COOKIE_SECONDS,
    SIGNUP_FLASH_COOKIE,
    type ShopKind,
    type ShopLink,
    type SignupFlash,
    type SignupFlow,
    type SignupState,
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
    readShopKind,
    readSignupRef,
    readSlugVerdict,
    readSuggestions,
    readUtm,
    shopLinkFrom,
    signupCookieName,
    viewForFlow,
} from "#/lib/signup/flow";
import { siteUrl } from "#/lib/site";

/** E5 provisions a whole shop, sample products included, so it gets longer than the other calls. */
const CREATE_TIMEOUT_MS = 20000;

/** What a submit asks for: the submitter's `intent` value. */
type SignupIntent = "phone" | "resend" | "edit" | "verify" | "enter" | "new" | "kind" | "kind_edit" | "create" | "restart";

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

/** How long a texted code works (`SIGNUP_CODE_TTL_SECONDS` in the API). */
const CODE_LIFE_MS = 120_000;

async function readFlow(): Promise<SignupFlow | null> {
    return decodeFlow((await cookies()).get(COOKIE)?.value, shopAdminUrl);
}

/**
 * Writes the signup cookie: httpOnly, `SameSite=Strict`, host-only, `Path=/`, never longer than the
 * token it holds (`until`) and at most 20 minutes.
 */
async function writeFlow(flow: SignupFlow) {
    const left = flow.token && flow.until ? (flow.until - now()) / 1000 : SIGNUP_COOKIE_SECONDS;
    (await cookies()).set(COOKIE, encodeFlow(flow), {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: Math.max(1, Math.min(SIGNUP_COOKIE_SECONDS, Math.floor(left))),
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
    /** The checked handoff URL (E5, or entering a shop): the no-JS submit is redirected to it, the island assigns it after the building screen. */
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

    /** Back to correct the number and it was right after all: the code already on the phone still counts. */
    const left = resend ? null : await readFlow();
    if (left?.editing && left.phone === phone && now() - left.sentAt < CODE_LIFE_MS) {
        const flow: SignupFlow = { ...left, editing: undefined };
        await writeFlow(flow);
        return { state: { view: viewForFlow(flow) } };
    }

    const startedAt = Number(field(form, "form_started_at"));
    const answer = await callSignup("/otp", {
        method: "POST",
        body: {
            phone,
            website: resend ? null : (field(form, "website")?.slice(0, 500) ?? null),
            form_started_at: !resend && Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
        },
    });

    if (answer && answer.status >= 200 && answer.status < 300) {
        const flow: SignupFlow = existing
            ? { phone: existing.phone, sentAt: now(), ref: existing.ref, utm: existing.utm, kind: existing.kind }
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

    const answer = await callSignup("/otp/verify", { method: "POST", body: { phone: flow.phone, code } });
    if (!answer || answer.status < 200 || answer.status >= 300) {
        const error = refusal(answer);
        if (error.code === "E_SIGNUP_PAUSED") return paused();
        return { state: { view: codeView, error } };
    }

    const token = answer.data?.verification_token;
    if (typeof token !== "string") return { state: { view: codeView, error: { code: "E_GENERIC" } } };
    const expiresAt = Date.parse(String(answer.data?.expires_at ?? ""));
    const until = Number.isFinite(expiresAt) ? expiresAt : now() + SIGNUP_COOKIE_SECONDS * 1000;
    const shops = shopsFrom(answer.data?.existing_shops);
    const next: SignupFlow = { ...flow, token, key: crypto.randomUUID(), until, shops: shops.length > 0 ? shops : undefined };
    delete next.cap;
    delete next.used;
    delete next.fresh;
    const stored = decodeFlow(encodeFlow(next), shopAdminUrl);
    if (!stored?.token) return { state: { view: codeView, error: { code: "E_GENERIC" } } };
    await writeFlow(stored);
    return { state: { view: viewForFlow(stored) } };
}

const expired = async (flow: SignupFlow | null): Promise<Outcome> => {
    await clearFlow();
    return {
        state: { view: { step: "phone", phone: flow?.phone }, error: { code: "E_VERIFICATION_EXPIRED" } },
        flash: flow ? { phone: flow.phone } : undefined,
    };
};

/**
 * Enter one of the phone's shops with the verification it just passed, no second code. The slug must
 * be one the API listed for this phone; the API checks the membership again. When the token cannot
 * be used any more, or its link does not check out, the shops stay on screen as sign-in links.
 */
async function enterShop(form: FormData): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token) return expired(flow);
    const slug = field(form, "shop");
    const shop = flow.shops?.find((entry) => entry.slug === slug);
    if (!shop) return { state: { view: viewForFlow(flow), error: { code: "E_GENERIC" } } };

    const answer = await callSignup("/enter", { method: "POST", body: { verification_token: flow.token, shop: shop.slug } });
    const ok = answer !== null && answer.status >= 200 && answer.status < 300;
    const handoff = answer?.data?.handoff_url;
    if (ok && isHandoffUrl(handoff, adminOriginFor(adminTemplate(), siteHost))) {
        await clearFlow();
        return { state: { view: { step: "entering", shopName: shop.name, handoffUrl: handoff } }, handoff };
    }

    const error = ok ? { code: "E_ENTER_FAILED" as const } : refusal(answer);
    if (error.code === "E_SIGNUP_PAUSED") return paused();
    if (error.code === "E_VERIFICATION_EXPIRED") return expired(flow);
    if (error.code === "E_VERIFICATION_USED" || error.code === "E_ENTER_FAILED") {
        const next: SignupFlow = { ...flow, used: true, cap: flow.cap ?? 1 };
        await writeFlow(next);
        return { state: { view: viewForFlow(next), error: { code: "E_ENTER_FAILED" } } };
    }
    return { state: { view: viewForFlow(flow), error } };
}

/** What the shop sells (`shop_kind`; empty is «skip»), or back to that question (`undefined`). No API call: it goes with E5. */
async function chooseKind(kind: SignupFlow["kind"]): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token) return expired(flow);
    const next = { ...flow, kind };
    await writeFlow(next);
    return { state: { view: viewForFlow(next) } };
}

/** «ساخت فروشگاه تازه» over the phone's existing shops. */
async function chooseNew(): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token) return expired(flow);
    if (flow.cap) return { state: { view: viewForFlow(flow), error: { code: "E_SIGNUP_SHOP_CAP", limit: flow.cap } } };
    const next = { ...flow, fresh: true };
    await writeFlow(next);
    return { state: { view: viewForFlow(next) } };
}

/**
 * An address for a shop whose owner left the field empty (only without JavaScript: the island fills
 * it while the name is typed): the name in Latin letters, or the first free alternative the API
 * offers when that one is taken. `null` when the name spells nothing.
 */
async function addressFor(shopName: string): Promise<string | null> {
    const made = suggestShopSlug(shopName);
    if (!made) return null;
    const answer = await callSignup(`/slug-check?slug=${encodeURIComponent(made)}`, { method: "GET" });
    const verdict = answer?.status === 200 ? readSlugVerdict(answer.data) : null;
    return verdict && !verdict.available ? (verdict.suggestions[0] ?? null) : made;
}

/**
 * E5: create the shop with the stored token and key. On 201 the cookie is deleted and the handoff URL
 * is followed only if it is exactly the new shop's own `/api/signup-handoff?code=sgh_…`; otherwise
 * the shop exists and the visitor gets its sign-in link (`E_HANDOFF`).
 */
async function createShop(form: FormData): Promise<Outcome> {
    const flow = await readFlow();
    if (!flow?.token || !flow.key) return expired(flow);
    const shopName = (field(form, "shop_name") ?? "").slice(0, 120);
    const slug = (field(form, "slug") ?? "").slice(0, 100);
    const samples = field(form, "with_samples") === "1";
    const kind = form.has("shop_kind") ? readShopKind(form.get("shop_kind")) : (flow.kind ?? null);
    const kept = { shopName, slug, samples };
    const shopView = (suggestions?: string[]) => ({ step: "shop" as const, kind, shopName, slug, samples, suggestions });

    /** UTF-16 units, as the API's `minLength(2).maxLength(60)` and the input's `maxLength` count them. */
    if (shopName.length < 2 || shopName.length > 60) {
        return { state: { view: shopView(), error: { code: "E_SHOP_NAME_INVALID" } }, flash: kept };
    }
    if (!slug) {
        const made = await addressFor(shopName);
        if (!made) return { state: { view: shopView(), error: { code: "E_SLUG_INVALID" } }, flash: kept };
        return {
            state: { view: { ...shopView(), slug: made }, error: { code: "E_SLUG_CONFIRM" } },
            flash: { ...kept, slug: made },
        };
    }

    const answer = await callSignup("", {
        method: "POST",
        headers: { "idempotency-key": flow.key },
        timeout: CREATE_TIMEOUT_MS,
        body: {
            verification_token: flow.token,
            shop_name: shopName,
            slug,
            ...(kind ? { shop_kind: kind } : {}),
            with_samples: samples,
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
    if (error.code === "E_VERIFICATION_EXPIRED") return expired(flow);
    if (error.code === "E_VERIFICATION_USED" || error.code === "E_SIGNUP_SHOP_CAP") {
        const shops = shopsFrom(answer?.error?.existing_shops);
        const next: SignupFlow = { ...flow, shops: shops.length > 0 ? shops : flow.shops, cap: error.limit ?? flow.cap ?? 1 };
        if (error.code === "E_VERIFICATION_USED") next.used = true;
        await writeFlow(next);
        return { state: { view: viewForFlow(next), error } };
    }
    if (error.code.startsWith("E_SLUG_")) {
        const suggestions = readSuggestions(answer?.error?.suggestions);
        return { state: { view: shopView(suggestions), error }, flash: { ...kept, suggestions } };
    }
    return { state: { view: shopView(), error }, flash: kept };
}

/**
 * «ویرایش شماره» / «شروع دوباره»: the number step comes back, the old number in it. A number still
 * waiting for its code is remembered, so sending the same one again returns to that code; anything
 * further along is dropped.
 */
async function restart(keepPhone: boolean): Promise<Outcome> {
    const flow = await readFlow();
    if (keepPhone && flow && !flow.token) await writeFlow({ ...flow, editing: true });
    else await clearFlow();
    const phone = keepPhone && flow ? flow.phone : undefined;
    return { state: { view: { step: "phone", phone } }, flash: phone ? { phone } : undefined };
}

async function run(intent: string | null, form: FormData): Promise<Outcome> {
    switch (intent as SignupIntent | null) {
        case "phone":
            return sendCode(form, false);
        case "resend":
            return sendCode(form, true);
        case "verify":
            return verifyCode(form);
        case "enter":
            return enterShop(form);
        case "kind":
            return chooseKind(readShopKind(field(form, "shop_kind")));
        case "kind_edit":
            return chooseKind(undefined);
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

/** `ref` and `utm_*` as a query, from the submitted form or the flow it continued. */
function originSearch(form: FormData, flow: SignupFlow | null): Record<string, string> {
    const ref = readSignupRef(field(form, "ref")) ?? flow?.ref;
    const utm = readUtm((name) => field(form, name)) ?? flow?.utm;
    return {
        ...(ref ? { ref } : {}),
        ...Object.fromEntries(Object.entries(utm ?? {}).map(([key, value]) => [`utm_${key}`, value])),
    };
}

/**
 * The signup page's one server action (PLAN P9.1). The submitter's `intent` names the step: `phone`
 * (E3), `resend` (E3 again), `verify` (E4), `enter` (one of the phone's shops), `new` (a new shop next
 * to existing ones), `kind` and `kind_edit` (what it sells), `create` (E5), `edit` and `restart` (drop
 * the flow).
 *
 * Two callers, one action:
 * - With JavaScript the island adds `js=1` and renders the returned state in place (the building
 *   screen, then `location.assign(handoff)`).
 * - Without it the browser posts natively and the action answers with a 303 (post/redirect/get): to
 *   `/signup` (with `?e=…` after a refusal; the step comes from the cookie, typed values from the
 *   one-minute flash cookie), or straight to the checked handoff URL after E5. A refresh never posts.
 */
export async function signupAction(previous: SignupState, form: FormData): Promise<SignupState> {
    const before = await readFlow();
    const outcome = await run(field(form, "intent"), form);
    const state: SignupState = { ...outcome.state, n: (previous.n ?? 0) + 1, now: now() };
    if (field(form, "js") === "1") return state;

    if (outcome.handoff) redirect(outcome.handoff);
    if (outcome.flash) await keepValues(outcome.flash);
    if (outcome.state.view.step === "ready") {
        redirect(routes.signup.generate(undefined, { ...errorSearch(outcome.state.error), s: outcome.state.view.slug }));
    }
    /** Back at the number there is no cookie to hold where the visitor came from, so the address does. */
    const origin = outcome.state.view.step === "phone" ? originSearch(form, before) : undefined;
    redirect(routes.signup.generate(undefined, { ...errorSearch(outcome.state.error), ...origin }));
}

/**
 * Keeps the island's kind choice in the cookie, so a refresh stays on the shop step. The island has
 * already moved on when this runs and sends the kind with E5 anyway, so it answers nothing.
 */
export async function rememberKind(kind: ShopKind | null): Promise<void> {
    const flow = await readFlow();
    if (flow?.token) await writeFlow({ ...flow, kind: readShopKind(kind) });
}
