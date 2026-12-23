"use server";
import { type AdminSchemas, BackendError } from "@raayti/sdk";
import { toEnglishDigits } from "@raayti/shared/digits";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getPathname } from "#/lib/i18n/navigation";
import { sanitizeNext } from "#/lib/next-param";
import { accountRoutes } from "#/lib/routes";
import { CONSOLE_URL, isShopSlug } from "#/lib/tenant/constants";

import { bearerApiServer, staffAuthApiServer } from "./api";
import { getImpersonation, getSession } from "./auth";
import { CSRF_COOKIE } from "./cookie-names";
import { revokeImpersonation } from "./impersonation";
import { clearImpersonation, clearSession, type SessionCookie, writeLastShop, writeSession } from "./session-cookies";

interface LoginState {
    ok: boolean;
    error: string | null;
    /**
     * On success, the path the client navigates to with a full-document load (see `LoginForm`): the
     * sanitized `next`, else the `/` resolver. A server-action `redirect()` would soft-navigate and
     * keep the signed-out page's client state around.
     */
    redirectTo?: string;
}

/** One staff sign-in answer (`StaffSession`). */
type StaffSession = AdminSchemas["schemas"]["StaffSession"];

/** The session cookie for a fresh staff sign-in: the global account token and the account's identity. */
export async function sessionFromStaff(staff: StaffSession): Promise<SessionCookie> {
    const name = staff.account.display_name?.trim();
    return {
        token: staff.token.value,
        accountId: Number(staff.account.id),
        email: staff.account.email ?? "",
        displayName: name ? name : (staff.account.email ?? staff.account.phone ?? `#${staff.account.id}`),
    };
}

/** Where a successful sign-in lands: the sanitized `next`, else the localized `/` resolver. */
function landingFor(formData: FormData, locale: string): string {
    const next = sanitizeNext(formData.get("next") as string | null);
    return next === "/" ? getPathname({ href: accountRoutes.root.generate(), locale, shop: null }) : next;
}

/**
 * The global staff sign-in (`POST /api/v1/staff/auth/login`, no shop header). Writes the session
 * cookie (the account token, which carries no shop) and lands on `next` or the `/` resolver. Any
 * member role may sign in; what each role may do is gated per shop by the capabilities.
 */
export async function loginAction(_state: LoginState, formData: FormData): Promise<LoginState> {
    const email = formData.get("email");
    const password = formData.get("password");
    const locale = (formData.get("__locale") as string | null) ?? "fa";
    if (typeof email !== "string" || typeof password !== "string" || email.length === 0 || password.length === 0) {
        return { ok: false, error: locale === "fa" ? "ایمیل و رمز عبور الزامی است." : "Email and password are required." };
    }

    const api = await staffAuthApiServer(locale);
    let staff: StaffSession | undefined;
    try {
        const result = await api.admin.POST("/api/v1/staff/auth/login", { body: { email, password } });
        staff = result.data?.data;
    } catch (err) {
        if (err instanceof BackendError && (err.status === 401 || err.status === 422)) {
            return { ok: false, error: locale === "fa" ? "ایمیل یا رمز عبور نادرست است." : "Invalid email or password." };
        }
        if (err instanceof BackendError && err.status === 429) {
            return {
                ok: false,
                error:
                    locale === "fa"
                        ? "تلاش‌ها زیاد بود. یک دقیقهٔ دیگر دوباره امتحان کنید."
                        : "Too many attempts. Try again in a minute.",
            };
        }
        return { ok: false, error: locale === "fa" ? "ورود ناموفق بود. دوباره تلاش کنید." : "Sign-in failed. Please try again." };
    }
    if (!staff?.token?.value) {
        return { ok: false, error: locale === "fa" ? "ورود ناموفق بود. دوباره تلاش کنید." : "Sign-in failed. Please try again." };
    }

    writeSession(await cookies(), await sessionFromStaff(staff));
    return { ok: true, error: null, redirectTo: landingFor(formData, locale) };
}

/** State of the admin's mobile sign-in form ({@link loginWithOtpAction}). */
export interface OtpLoginState {
    ok: boolean;
    error: string | null;
    /** `phone` until a code was sent, then `code`. */
    step: "phone" | "code";
    /** The number the code went to, as typed (kept for the verify step and "edit number"). */
    phone: string;
    /** When the last code was sent (epoch ms), so the form can count down to a resend. */
    sentAt?: number;
    redirectTo?: string;
}
/**
 * Step 1 of the mobile sign-in: `POST /api/v1/staff/auth/otp/request` (global, no shop header). The
 * API texts a code only to an account's phone and answers the same for any other number, so this
 * always moves on to the code step (no account enumeration); only a malformed number or a rate
 * limit stays on the phone step.
 */
async function requestLoginCode(formData: FormData, locale: string): Promise<OtpLoginState> {
    const raw = String(formData.get("phone") ?? "");
    const phone = normalizeIranianMobile(raw);
    if (phone === null) {
        return {
            ok: false,
            step: "phone",
            phone: raw,
            error: locale === "fa" ? "شمارهٔ موبایل معتبر وارد کنید." : "Enter a valid mobile number.",
        };
    }
    const api = await staffAuthApiServer(locale);
    try {
        await api.admin.POST("/api/v1/staff/auth/otp/request", { body: { phone } });
    } catch (err) {
        if (err instanceof BackendError && err.status === 429) {
            return {
                ok: false,
                step: "phone",
                phone,
                error:
                    locale === "fa"
                        ? "درخواست‌ها زیاد بود. چند دقیقهٔ دیگر دوباره امتحان کنید."
                        : "Too many requests. Try again in a few minutes.",
            };
        }
        /** `E_STAFF_SMS_UNAVAILABLE`: no text message can leave at all, so say that and name the other way in. */
        if (err instanceof BackendError && err.status === 503) {
            return {
                ok: false,
                step: "phone",
                phone,
                error:
                    locale === "fa"
                        ? "الان نمی‌توانیم پیامک بفرستیم. چند دقیقهٔ دیگر دوباره امتحان کنید یا با ایمیل وارد شوید."
                        : "We can't send text messages right now. Try again in a few minutes, or sign in with your email.",
            };
        }
        return {
            ok: false,
            step: "phone",
            phone,
            error: locale === "fa" ? "ارسال کد ممکن نشد. دوباره تلاش کنید." : "We couldn't send the code. Please try again.",
        };
    }
    return { ok: false, step: "code", phone, error: null, sentAt: Date.now() };
}

/**
 * Step 2: `POST /api/v1/staff/auth/otp/verify` (never creates an account), then the same session
 * cookie as {@link loginAction}.
 */
async function verifyLoginCode(formData: FormData, locale: string): Promise<OtpLoginState> {
    const phone = normalizeIranianMobile(String(formData.get("phone") ?? ""));
    const code = toEnglishDigits(String(formData.get("code") ?? "")).replace(/\D/g, "");
    if (phone === null) {
        return {
            ok: false,
            step: "phone",
            phone: "",
            error: locale === "fa" ? "شمارهٔ موبایل معتبر وارد کنید." : "Enter a valid mobile number.",
        };
    }
    if (code.length !== 6) {
        return { ok: false, step: "code", phone, error: locale === "fa" ? "کد ۶ رقمی را وارد کنید." : "Enter the 6-digit code." };
    }
    const api = await staffAuthApiServer(locale);
    let staff: StaffSession | undefined;
    try {
        const { data } = await api.admin.POST("/api/v1/staff/auth/otp/verify", { body: { phone, code } });
        staff = data?.data;
    } catch (err) {
        if (err instanceof BackendError && err.status === 429) {
            return {
                ok: false,
                step: "code",
                phone,
                error:
                    locale === "fa"
                        ? "تلاش‌های ناموفق زیاد بود. ۱۵ دقیقهٔ دیگر دوباره امتحان کنید."
                        : "Too many wrong codes. Try again in 15 minutes.",
            };
        }
        if (err instanceof BackendError && err.status === 422) {
            return {
                ok: false,
                step: "code",
                phone,
                error: locale === "fa" ? "کد نادرست است یا منقضی شده." : "The code is wrong or has expired.",
            };
        }
        return {
            ok: false,
            step: "code",
            phone,
            error: locale === "fa" ? "ورود ناموفق بود. دوباره تلاش کنید." : "Sign-in failed. Please try again.",
        };
    }
    if (!staff?.token?.value) {
        return {
            ok: false,
            step: "code",
            phone,
            error: locale === "fa" ? "ورود ناموفق بود. دوباره تلاش کنید." : "Sign-in failed. Please try again.",
        };
    }

    writeSession(await cookies(), await sessionFromStaff(staff));
    return { ok: true, step: "code", phone, error: null, redirectTo: landingFor(formData, locale) };
}

/**
 * The admin's mobile sign-in, one action for the whole form (`intent`): `request` sends a code (and
 * re-sends one), `verify` checks it and writes the session cookies, `edit` goes back to the number.
 * Navigation happens on the client — see the `redirectTo` note on {@link LoginState}.
 */
export async function loginWithOtpAction(_state: OtpLoginState, formData: FormData): Promise<OtpLoginState> {
    const locale = (formData.get("__locale") as string | null) ?? "fa";
    const intent = formData.get("intent");
    if (intent === "verify") {
        const result = await verifyLoginCode(formData, locale);
        /** A wrong code keeps the resend countdown of the code already sent. */
        const sentAt = Number(formData.get("sent_at"));
        return result.step === "code" && Number.isFinite(sentAt) && sentAt > 0 ? { ...result, sentAt } : result;
    }
    if (intent === "edit") return { ok: false, step: "phone", phone: String(formData.get("phone") ?? ""), error: null };
    const result = await requestLoginCode(formData, locale);
    /**
     * A resend (the form carries `sent_at`) that fails on a rate limit or a send error keeps the
     * code step and the code already sent, which is likely still valid; only a number that no longer
     * parses goes back to the phone step.
     */
    const sentAt = Number(formData.get("sent_at"));
    const isResend = Number.isFinite(sentAt) && sentAt > 0;
    if (isResend && result.step === "phone" && result.error !== null && normalizeIranianMobile(result.phone) !== null) {
        return { ...result, step: "code", sentAt };
    }
    return result;
}

/**
 * Re-stamps the identity fields cached in the session cookie after the person edits their profile,
 * so the top bar's name and email update without a new sign-in. The token is kept.
 */
export async function refreshSessionIdentityAction(identity: { email: string; displayName: string }): Promise<void> {
    const session = await getSession();
    if (session === null) return;
    const store = await cookies();
    writeSession(store, { ...session, email: identity.email, displayName: identity.displayName }, store.get(CSRF_COOKIE)?.value);
}

/**
 * Signs out: revokes the account token and any console impersonation in this browser (best effort;
 * an operator usually has no session of their own, only the impersonation), clears the session,
 * CSRF, impersonation and last-shop cookies, and returns `/login?signedOut=1`, where the page
 * deletes this browser's cached query stores. Navigation happens on the client with a full load.
 */
export async function logoutAction(locale: string = "fa"): Promise<{ redirectTo: string }> {
    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    const store = await cookies();
    const revokeSession = async () => {
        if (session === null) return;
        try {
            const api = bearerApiServer({ token: session.token });
            await api.admin.POST("/api/v1/staff/auth/logout", {});
        } catch {
            /** Best-effort revocation. The cookie is cleared either way. */
        }
    };
    await Promise.all([revokeSession(), revokeImpersonation(impersonation)]);
    clearSession(store);
    return { redirectTo: getPathname({ href: accountRoutes.login.generate(undefined, { signedOut: "1" }), locale, shop: null }) };
}

/**
 * Exit a console impersonation of `shop` (RULE D). Calls `POST /api/v1/staff/auth/impersonation/stop`
 * with the impersonation token (the API deletes it and stamps `ended_at` on the audit event), clears
 * **only** the impersonation cookie (the person's own session in this browser stays), and returns the
 * operator to the console, or the `/` resolver when no console URL is configured. The revoke is best
 * effort: the cookie is cleared regardless.
 *
 * It **redirects from the action**: clearing the cookie makes Next re-render the shop page in the
 * same response, and without the impersonation that render leaves the page (to sign-in) before a
 * returned path could reach the client.
 */
export async function stopImpersonationAction(shop: string): Promise<never> {
    const impersonation = await getImpersonation();
    if (impersonation !== null && isShopSlug(shop)) await revokeImpersonation(impersonation);
    clearImpersonation(await cookies());
    redirect(
        CONSOLE_URL.length > 0 ? CONSOLE_URL : getPathname({ href: accountRoutes.root.generate(), locale: "fa", shop: null }),
    );
}

/**
 * The switcher's choice (`docs/multi-workspace.md` §2.1.2): checks through `/staff/me` that the
 * account still belongs to `slug` (and that the shop is not suspended or closed), then writes the
 * last-shop hint. The client then does a full navigation into the shop, so nothing of the old
 * shop's React tree, query cache or SSE stream survives.
 */
export async function chooseShopAction(slug: string): Promise<{ ok: boolean }> {
    const session = await getSession();
    if (session === null || !isShopSlug(slug)) return { ok: false };
    try {
        const api = bearerApiServer({ token: session.token });
        const { data } = await api.admin.GET("/api/v1/staff/me", {});
        const member = data?.data.memberships.some((m) => m.shop.slug === slug && m.shop.status !== "suspended");
        if (!member) return { ok: false };
    } catch {
        return { ok: false };
    }
    writeLastShop(await cookies(), slug);
    return { ok: true };
}
