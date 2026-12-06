import { type AdminSchemas, BackendError } from "@raayti/sdk";
import "server-only";
import { cookies, headers } from "next/headers";
import { notFound, redirect as rawRedirect } from "next/navigation";
import { cache } from "react";

import { bearerApiServer } from "#/lib/api";
import { redirect } from "#/lib/i18n/navigation";
import { SHOP_TOP_SEGMENTS } from "#/lib/i18n/shop-paths";
import { sanitizeNext } from "#/lib/next-param";
import { accountRoutes } from "#/lib/routes";
import { type Capability, type CapabilityMap, isAllowed } from "#/lib/shop/capabilities";
import { isAvailableShopStatus } from "#/lib/shop/shop-status";
import { isShopSlug, REQUEST_URL_HEADER } from "#/lib/tenant/constants";

import { IMPERSONATION_COOKIE, LAST_SHOP_COOKIE, SESSION_COOKIE } from "./cookie-names";
import { type ImpersonationCookie, parseImpersonation, parseSession, type SessionCookie, tokenForShop } from "./session-cookies";

/**
 * Session helpers for the single admin host (`docs/multi-workspace.md` §2.3, §5.2.3). The session
 * cookie holds one global account token (`act_…`) that carries no shop and no role; every shop page
 * names its shop in the path, and the API re-reads the membership on each request. A console
 * impersonation lives in its own cookie and is used only on its pinned shop's paths.
 *
 * Server actions live in `./auth-actions.ts` because Next.js requires the `"use server"` directive
 * at the top of a dedicated module. Cookie writes all go through `./session-cookies.ts`.
 */

/** Cookie names (`__Host-` prefixed in production) and the expiry helper: `./cookie-names`. */
export { CSRF_COOKIE, expiredCookie, SECURE_COOKIES, SESSION_COOKIE } from "./cookie-names";

export type AdminSession = SessionCookie;
export type AdminMembership = AdminSchemas["schemas"]["AdminMembership"];
export type StaffMe = AdminSchemas["schemas"]["StaffMe"];

export async function getSession(): Promise<AdminSession | null> {
    return parseSession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** The live (unexpired) impersonation cookie, if any. */
export async function getImpersonation(): Promise<ImpersonationCookie | null> {
    return parseImpersonation((await cookies()).get(IMPERSONATION_COOKIE)?.value);
}

/** The last-used shop hint (never authority). */
export async function getLastShop(): Promise<string | null> {
    const value = (await cookies()).get(LAST_SHOP_COOKIE)?.value;
    return isShopSlug(value) ? value : null;
}

/** The bearer for `shop`'s paths: its impersonation token when pinned there, else the session's. */
export async function shopToken(shop: string): Promise<{ token: string; impersonating: boolean } | null> {
    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    return tokenForShop(session, impersonation, shop);
}

/** The path and query the browser asked for (set by the proxy), as a safe `next` value. */
async function currentNext(): Promise<string> {
    return sanitizeNext((await headers()).get(REQUEST_URL_HEADER));
}

/** Redirects to the sign-in page with `next` = the current page (when it is a safe page route). */
export async function redirectToLogin(locale: string): Promise<never> {
    const next = await currentNext();
    return redirect({
        href: accountRoutes.login.generate(undefined, next === "/" ? undefined : { next }),
        locale,
        shop: null,
    });
}

/**
 * The API answered 401 to a token this browser holds: hands off to `/api/session/expired`, the route
 * that clears the refused cookie (a server component cannot) and then opens the sign-in page, or goes
 * back to the page when the person's own session still works. Redirecting straight to `/login`
 * would loop: the stale cookie stays, and the sign-in page sends a signed-in browser back to `next`.
 */
export async function redirectToSignInAgain(locale: string): Promise<never> {
    const query = new URLSearchParams({ locale, next: await currentNext() });
    return rawRedirect(`/api/session/expired?${query.toString()}`);
}

/**
 * Whether the sign-in page may skip its form and send the browser on: the session cookie's token
 * must still work (`GET /staff/me`). `?expired=1` (set by `/api/session/expired` when it found no
 * token to clear) always shows the form, so the page can never bounce back into a guard that keeps
 * answering 401.
 */
export async function signedInForLogin(locale: string, expired: boolean): Promise<boolean> {
    if (expired) return false;
    const session = await getSession();
    if (session === null) return false;
    return (await fetchStaffMe(session.token, locale)) !== null;
}

/**
 * Sends the browser to a sanitized `next` (already a full, possibly locale-prefixed path), or to the
 * localized `/` resolver when there is none.
 */
export function redirectToNext(next: string, locale: string): never {
    if (next === "/") return redirect({ href: accountRoutes.root.generate(), locale, shop: null });
    return rawRedirect(next);
}

/** An account page's guard: the session, or the sign-in page with `next`. */
export async function requireAccount(locale: string): Promise<AdminSession> {
    const session = await getSession();
    if (session === null) return redirectToLogin(locale);
    return session;
}

/** `GET /api/v1/staff/me` with `token`, or `null` on any failure (callers degrade, never block). */
export async function fetchStaffMe(token: string, locale: string): Promise<StaffMe | null> {
    try {
        const api = bearerApiServer({ token, locale });
        const { data } = await api.admin.GET("/api/v1/staff/me", {});
        return data?.data ?? null;
    } catch {
        return null;
    }
}

/** `/staff/me`, or the cookie-clearing sign-in hop on a 401 (an outage throws: it must not sign anyone out). */
async function staffMeOrLogin(token: string, locale: string): Promise<StaffMe> {
    try {
        const api = bearerApiServer({ token, locale });
        const { data } = await api.admin.GET("/api/v1/staff/me", {});
        if (data?.data) return data.data;
    } catch (err) {
        if (err instanceof BackendError && err.status === 401) return redirectToSignInAgain(locale);
        throw err;
    }
    throw new Error("GET /staff/me returned no body");
}

/** The account page's data: the session plus `/staff/me` (401 → sign-in). Cached per request. */
export const requireAccountMe = cache(async (locale: string): Promise<{ session: AdminSession; me: StaffMe }> => {
    const session = await requireAccount(locale);
    return { session, me: await staffMeOrLogin(session.token, locale) };
});

/** Why a shop answered `503 E_TENANT_UNAVAILABLE` before auth. */
export type UnavailableReason = "suspended" | "archived" | "maintenance";

/** What the shop shell renders. */
export type ShopAccess =
    | {
          kind: "member";
          shop: string;
          membership: AdminMembership;
          /** The switcher payload; `null` when `/staff/me` failed (the switcher then lists this shop only). */
          me: StaffMe | null;
          session: AdminSession | null;
          impersonation: ImpersonationCookie | null;
      }
    | { kind: "unavailable"; shop: string; reason: UnavailableReason };

function unavailableReason(err: BackendError): UnavailableReason | null {
    if (err.status !== 503) return null;
    const first = (err.body as { errors?: Array<{ code?: string; reason?: string }> } | undefined)?.errors?.[0];
    if (first?.code !== "E_TENANT_UNAVAILABLE") return null;
    return first.reason === "archived" || first.reason === "maintenance" ? first.reason : "suspended";
}

/**
 * The shop shell's guard (`docs/multi-workspace.md` §2.5): `GET /admin/membership` with the shop
 * from the path. No token → the sign-in page with `next`; a 401 → {@link redirectToSignInAgain},
 * which clears the refused cookie first; a 404 (no such shop, or not a member: the API answers both
 * with the same bytes) → `notFound()`, which `[shop]/not-found.tsx`
 * renders with one copy for both; a 503 `E_TENANT_UNAVAILABLE` → the shop-unavailable view. The
 * switcher payload (`GET /staff/me`) is a separate call: listing memberships reads across shops and
 * must not run inside the shop's request transaction. Cached per request.
 */
export const requireMembership = cache(async (locale: string, shop: string): Promise<ShopAccess> => {
    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    const bearer = tokenForShop(session, impersonation, shop);
    if (bearer === null) return redirectToLogin(locale);

    const api = bearerApiServer({ token: bearer.token, locale, shop });
    const [membership, me] = await Promise.all([
        api.admin.GET("/api/v1/admin/membership", {}).then(
            ({ data }) => ({ ok: true as const, data: data?.data ?? null }),
            (err: unknown) => ({ ok: false as const, err }),
        ),
        fetchStaffMe(bearer.token, locale),
    ]);

    if (membership.ok && membership.data) {
        return { kind: "member", shop, membership: membership.data, me, session, impersonation };
    }
    const err = membership.ok ? null : membership.err;
    if (err instanceof BackendError) {
        if (err.status === 401) return redirectToSignInAgain(locale);
        const reason = unavailableReason(err);
        if (reason !== null) return { kind: "unavailable", shop, reason };
        if (err.status === 404 || err.status === 403) {
            await redirectFromBareRouteName(locale, shop, me);
            notFound();
        }
    }
    throw err ?? new Error("GET /admin/membership returned no body");
});

/**
 * A shop route name typed on the bare host out of habit (`/orders` instead of `/aurora/orders`):
 * when the "shop" is one of the shop's top-level route names and the last-shop cookie names a shop
 * the account still belongs to, send the browser there with the rest of the path. It reveals
 * nothing a non-member could not learn (the redirect depends only on the caller's own cookie).
 */
async function redirectFromBareRouteName(locale: string, segment: string, me: StaffMe | null): Promise<void> {
    if (!SHOP_TOP_SEGMENTS.has(segment) || me === null) return;
    const last = await getLastShop();
    if (last === null || !me.memberships.some((m) => m.shop.slug === last && isAvailableShopStatus(m.shop.status))) return;
    const requested = (await headers()).get(REQUEST_URL_HEADER) ?? `/${segment}`;
    const path = stripLocale(requested);
    if (!path.startsWith(`/${segment}`)) return;
    redirect({ href: path, locale, shop: last });
}

function stripLocale(path: string): string {
    const match = /^\/(en|fa)(?=\/|$)/.exec(path);
    return match ? path.slice(match[0].length) || "/" : path;
}

/** A gated section's guard, called from its page (never a layout): refused → `notFound()`. */
export function requireCapability(capabilities: CapabilityMap, capability: Capability): void {
    if (!isAllowed(capabilities, capability)) notFound();
}

/** The member's capabilities for a page guard (the shell already resolved them; this reuses the cache). */
export async function shopCapabilities(locale: string, shop: string): Promise<CapabilityMap> {
    const access = await requireMembership(locale, shop);
    if (access.kind !== "member") notFound();
    return access.membership.capabilities;
}
