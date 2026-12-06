"use server";

import { type AdminSchemas, BackendError, createApiClient } from "@raayti/sdk";
import { toEnglishDigits } from "@raayti/shared/digits";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { cookies, headers } from "next/headers";
import { randomUUID } from "node:crypto";

import { getPathname } from "#/lib/i18n/navigation";
import { canUseAdminPanel } from "#/lib/panel-roles";
import { routes } from "#/lib/routes";
import { CONSOLE_URL, TENANT_HEADER } from "#/lib/tenant/constants";
import { tenantRefFromHeaders } from "#/lib/tenant/current-tenant";

import { apiOrigin, clientIpHeaders } from "./api-origin";
import { CSRF_COOKIE, expiredCookie, getSession, SESSION_COOKIE } from "./auth";

interface LoginState {
    ok: boolean;
    error: string | null;
    /**
     * On success, the locale-aware path the client should navigate to. We do **not** `redirect()`
     * from the server action: Next resolves a server-action redirect by issuing an internal
     * server-side `fetch` to sub-render the destination, and that fetch hits the server's own
     * loopback origin (`localhost`) rather than the tenant `Host` — so the per-tenant middleware
     * (`proxy.ts`) resolves no shop and renders "unknown shop" (visible as a flash that "fixes
     * itself" on manual refresh). A real browser navigation from the client always carries the
     * shop's `Host`, so the middleware resolves the right tenant. {@link LoginForm} reads this and
     * calls `window.location.assign`.
     */
    redirectTo?: string;
}

/** One staff sign-in answer (`StaffSession`). */
type StaffSession = AdminSchemas["schemas"]["StaffSession"];

/**
 * The session fields for this Host's shop out of a global staff sign-in, or `null` when the account
 * has no membership here (or only one the panel does not admit yet). Bridge until P4-admin moves
 * the admin onto one host (`docs/multi-workspace.md` §5.2.3): the account token is global, the
 * cookie stays pinned to this Host's shop.
 */
function sessionForShop(
    staff: StaffSession,
    tenant: string,
): { token: string; userId: number; email: string; displayName: string; tenantSlug: string } | null {
    const membership = staff.memberships.find((m) => m.shop.slug === tenant || String(m.shop.id) === tenant);
    if (!membership || !canUseAdminPanel(membership.role)) return null;
    const name = staff.account.display_name?.trim();
    return {
        token: staff.token.value,
        userId: Number(membership.membership_id),
        email: staff.account.email ?? "",
        displayName: name ? name : (staff.account.email ?? staff.account.phone ?? `#${staff.account.id}`),
        tenantSlug: tenant,
    };
}

/**
 * Calls the global staff sign-in (`POST /api/v1/staff/auth/login`, no shop header) and stores the
 * account token plus the identity in the `admin_session` cookie (httpOnly) when the account belongs
 * to this Host's shop. The cookie payload is `{ token, userId, email, displayName, tenantSlug }`
 * JSON so `getSession()` can deserialise it without round-tripping to the API on every page render.
 *
 * The Host still names the shop (RULE A) until P4-admin: the ref is pinned into the session and
 * re-checked on every request against the `Host`, and every admin call forwards it as
 * `X-Raayti-Tenant` (the API re-reads the membership each time).
 */
export async function loginAction(_state: LoginState, formData: FormData): Promise<LoginState> {
    const email = formData.get("email");
    const password = formData.get("password");
    const locale = (formData.get("__locale") as string | null) ?? "fa";
    if (typeof email !== "string" || typeof password !== "string" || email.length === 0 || password.length === 0) {
        return { ok: false, error: locale === "fa" ? "ایمیل و رمز عبور الزامی است." : "Email and password are required." };
    }

    /**
     * No resolvable shop on this `Host` — the admin is per-tenant, so there is nothing to log into.
     * The middleware already rewrites such hosts to the "unknown shop" page; this guards the action
     * path (server actions bypass the middleware matcher).
     */
    const tenant = await tenantRefFromHeaders();
    if (tenant === null) {
        return {
            ok: false,
            error: locale === "fa" ? "این آدرس به هیچ فروشگاهی متصل نیست." : "This address isn't connected to a shop.",
        };
    }

    const api = createApiClient({
        baseUrl: apiOrigin(),
        locale,
        /** The browser's IP, so the API's per-IP sign-in limit counts this visitor, not the server. */
        headers: clientIpHeaders(await headers()),
    });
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

    const session = sessionForShop(staff, tenant);
    if (session === null) {
        return {
            ok: false,
            error:
                locale === "fa"
                    ? "حساب کاربری شما اجازه ورود به پنل این فروشگاه را ندارد."
                    : "This account is not allowed in this shop's admin panel.",
        };
    }

    const store = await cookies();
    store.set(SESSION_COOKIE, JSON.stringify(session), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 7,
    });
    /**
     * Companion CSRF token: readable by client JS so the React Query mutation helpers can echo it
     * into the `X-CSRF-Token` header. The route handler proxy rejects mutations whose header value
     * doesn't match this cookie, blocking cross-origin requests even if the SameSite policy ever
     * relaxes.
     */
    store.set(CSRF_COOKIE, randomUUID(), {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 7,
    });
    return { ok: true, error: null, redirectTo: getPathname({ href: routes.dashboard.generate(), locale }) };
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

/** The shop on this Host, or the "not connected" message. */
async function loginTenant(locale: string): Promise<{ tenant: string } | { error: string }> {
    const tenant = await tenantRefFromHeaders();
    if (tenant !== null) return { tenant };
    return { error: locale === "fa" ? "این آدرس به هیچ فروشگاهی متصل نیست." : "This address isn't connected to a shop." };
}

/** Writes the session + CSRF cookies exactly as {@link loginAction} does. */
async function writeSessionCookies(session: {
    token: string;
    userId: number;
    email: string;
    displayName: string;
    tenantSlug: string;
}) {
    const store = await cookies();
    const options = {
        sameSite: "lax" as const,
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 7,
    };
    store.set(SESSION_COOKIE, JSON.stringify(session), { ...options, httpOnly: true });
    store.set(CSRF_COOKIE, randomUUID(), { ...options, httpOnly: false });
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
    const resolved = await loginTenant(locale);
    if ("error" in resolved) return { ok: false, step: "phone", phone, error: resolved.error };

    const api = createApiClient({
        baseUrl: apiOrigin(),
        locale,
        headers: clientIpHeaders(await headers()),
    });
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
 * Step 2: `POST /api/v1/staff/auth/otp/verify` (never creates an account), then the same cookies as
 * {@link loginAction} when the account belongs to this Host's shop.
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
    const resolved = await loginTenant(locale);
    if ("error" in resolved) return { ok: false, step: "code", phone, error: resolved.error };

    const api = createApiClient({
        baseUrl: apiOrigin(),
        locale,
        headers: clientIpHeaders(await headers()),
    });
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
    const session = staff?.token?.value ? sessionForShop(staff, resolved.tenant) : null;
    if (session === null) {
        return {
            ok: false,
            step: "code",
            phone,
            error: locale === "fa" ? "ورود ناموفق بود. دوباره تلاش کنید." : "Sign-in failed. Please try again.",
        };
    }

    await writeSessionCookies(session);
    return { ok: true, step: "code", phone, error: null, redirectTo: getPathname({ href: routes.dashboard.generate(), locale }) };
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
 * Clears the session and tells the caller where to go next. Like {@link loginAction}, navigation
 * happens client-side (see the `redirectTo` note there) — {@link UserMenu} calls `window.location`
 * with the returned path so the post-logout `/login` render lands on the shop's own `Host`.
 */
/**
 * Re-stamps the identity fields cached in the `admin_session` cookie after the admin edits their
 * profile, so the topbar's name + email update without a re-login. The token and tenant are kept.
 */
export async function refreshSessionIdentityAction(identity: { email: string; displayName: string }): Promise<void> {
    const session = await getSession();
    if (session === null) return;
    const store = await cookies();
    store.set(SESSION_COOKIE, JSON.stringify({ ...session, email: identity.email, displayName: identity.displayName }), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 7,
    });
}

export async function logoutAction(): Promise<{ redirectTo: string }> {
    const session = await getSession();
    const store = await cookies();
    if (session) {
        try {
            const api = createApiClient({
                baseUrl: apiOrigin(),
                token: session.token,
            });
            await api.admin.POST("/api/v1/staff/auth/logout", {});
        } catch {
            /** Best-effort revocation. The cookie is cleared either way. */
        }
    }
    store.set(expiredCookie(SESSION_COOKIE));
    store.set(expiredCookie(CSRF_COOKIE));
    return { redirectTo: getPathname({ href: routes.login.generate(), locale: "fa" }) };
}

/**
 * Exit an impersonation session (RULE D). Calls `POST /api/v1/staff/auth/impersonation/stop` so the
 * API deletes the short-lived pinned token and stamps `ended_at` on the audit event, clears the
 * admin cookies, and returns the platform operator to the control plane (`NEXT_PUBLIC_CONSOLE_URL`)
 * — or this shop's login when no console URL is configured. Best-effort on the revoke: the cookies
 * are cleared regardless, so the operator always leaves the impersonated session.
 *
 * Navigation happens client-side ({@link ImpersonationBanner}) — see the `redirectTo` note on
 * {@link loginAction} for why a server-action redirect would land on the platform "unknown shop".
 * Returns the control-plane URL when configured, else this shop's login.
 */
export async function stopImpersonationAction(): Promise<{ redirectTo: string }> {
    const session = await getSession();
    const tenant = await tenantRefFromHeaders();
    if (session) {
        try {
            const api = createApiClient({
                baseUrl: apiOrigin(),
                token: session.token,
                ...(tenant ? { headers: { [TENANT_HEADER]: tenant } } : {}),
            });
            await api.admin.POST("/api/v1/staff/auth/impersonation/stop", {});
        } catch {
            /** Best-effort: the cookies are cleared either way so the impersonation can't continue. */
        }
    }
    const store = await cookies();
    store.set(expiredCookie(SESSION_COOKIE));
    store.set(expiredCookie(CSRF_COOKIE));

    return { redirectTo: CONSOLE_URL.length > 0 ? CONSOLE_URL : getPathname({ href: routes.login.generate(), locale: "fa" }) };
}
