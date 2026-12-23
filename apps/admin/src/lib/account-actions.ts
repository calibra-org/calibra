"use server";

import { BackendError } from "@raayti/sdk";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { getPathname } from "#/lib/i18n/navigation";
import { accountRoutes, routes } from "#/lib/routes";
import { readShopKind, readSuggestions } from "#/lib/shops/new-shop";
import { isShopSlug } from "#/lib/tenant/constants";

import { bearerApiServer, staffAuthApiServer } from "./api";
import { clientIpHeaders } from "./api-origin";
import { getImpersonation, getSession } from "./auth";
import { sessionFromStaff } from "./auth-actions";
import { INVITE_COOKIE, LAST_SHOP_COOKIE } from "./cookie-names";
import { revokeImpersonation } from "./impersonation";
import { INVITATION_TOKEN_RE } from "./invitations/arrival";
import { clearInviteToken, clearLastShop, clearSession, writeLastShop, writeSession } from "./session-cookies";

/**
 * Account-level server actions (`docs/multi-workspace.md` §5.2.6): accepting an invitation, creating
 * a shop, the shop list's invitation answers. Each returns an error **code** the page translates
 * (never a sentence), or the path the client opens with a full load, so the next shop's tree starts
 * clean.
 */

export interface ActionResult {
    ok: boolean;
    /** An API error code (`E_…`) or a local one (`signed_out`, `invalid`, `failed`). */
    error: string | null;
    /** On success: where the client navigates (full load). */
    redirectTo?: string;
    /** Extra facts for the error (the shop cap's `used` / `max`). */
    meta?: Record<string, number>;
}

function codeOf(err: unknown): string {
    if (!(err instanceof BackendError)) return "failed";
    const first = (err.body as { errors?: Array<{ code?: string }> } | undefined)?.errors?.[0];
    if (typeof first?.code === "string") return first.code;
    if (err.status === 422) return "invalid";
    if (err.status === 429) return "E_TOO_MANY_REQUESTS";
    return "failed";
}

function metaOf(err: unknown): Record<string, number> | undefined {
    if (!(err instanceof BackendError)) return undefined;
    const first = (err.body as { errors?: Array<{ meta?: Record<string, unknown>; used?: unknown; max?: unknown }> } | undefined)
        ?.errors?.[0];
    const source = (first?.meta ?? first ?? {}) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const key of ["used", "max"]) if (typeof source[key] === "number") out[key] = source[key] as number;
    return Object.keys(out).length > 0 ? out : undefined;
}

function dashboardOf(slug: string, locale: string): string {
    return getPathname({ href: routes.dashboard.generate(), locale, shop: slug });
}

async function inviteToken(): Promise<string | null> {
    const value = (await cookies()).get(INVITE_COOKIE)?.value;
    return typeof value === "string" && INVITATION_TOKEN_RE.test(value) ? value : null;
}

/**
 * Accepts the invitation in the invite cookie as the signed-in account
 * (`POST /staff/invitations/accept`), then lands in the shop. A mismatched email answers
 * `E_INVITATION_EMAIL_MISMATCH` and the invitation stays usable.
 */
export async function acceptInviteAction(locale: string): Promise<ActionResult> {
    const [session, token] = await Promise.all([getSession(), inviteToken()]);
    if (session === null) return { ok: false, error: "signed_out" };
    if (token === null) return { ok: false, error: "E_INVITATION_NOT_FOUND" };
    try {
        const api = bearerApiServer({ token: session.token, locale });
        const { data } = await api.admin.POST("/api/v1/staff/invitations/accept", { body: { token } });
        const slug = data?.data.shop.slug;
        if (!slug) return { ok: false, error: "failed" };
        const store = await cookies();
        clearInviteToken(store);
        writeLastShop(store, slug);
        return { ok: true, error: null, redirectTo: dashboardOf(slug, locale) };
    } catch (err) {
        return { ok: false, error: codeOf(err) };
    }
}

export interface RegisterState extends ActionResult {
    /** The field an error points at, so the form marks it. */
    field?: "display_name" | "password" | "password_confirmation";
}

/**
 * A new account for the invited email, then the membership and a session
 * (`POST /staff/invitations/register-and-accept`). The email comes from the invitation, never the
 * form; the link proved the mailbox.
 *
 * Success **redirects from the action** rather than returning a path: writing the session and
 * clearing the invite cookie make Next re-render `/invite`, which then has no invitation to show,
 * so the form is unmounted before a client effect could navigate.
 */
export async function registerAndAcceptAction(_state: RegisterState, formData: FormData): Promise<RegisterState> {
    const locale = String(formData.get("__locale") ?? "fa") === "en" ? "en" : "fa";
    const displayName = String(formData.get("display_name") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const confirmation = String(formData.get("password_confirmation") ?? "");
    if (displayName.length === 0) return { ok: false, error: "name_required", field: "display_name" };
    if (password.length < 8) return { ok: false, error: "password_short", field: "password" };
    if (password !== confirmation) return { ok: false, error: "password_mismatch", field: "password_confirmation" };
    const token = await inviteToken();
    if (token === null) return { ok: false, error: "E_INVITATION_NOT_FOUND" };
    let target: string;
    try {
        const api = await staffAuthApiServer(locale);
        const { data } = await api.admin.POST("/api/v1/staff/invitations/register-and-accept", {
            body: { token, password, display_name: displayName, locale },
        });
        const session = data?.data;
        const slug = (session as { invitation?: { shop?: { slug?: string } } } | undefined)?.invitation?.shop?.slug;
        if (!session?.token?.value || !slug) return { ok: false, error: "failed" };
        const store = await cookies();
        writeSession(store, await sessionFromStaff(session));
        clearInviteToken(store);
        writeLastShop(store, slug);
        target = dashboardOf(slug, locale);
    } catch (err) {
        const code = codeOf(err);
        return { ok: false, error: code, ...(code === "invalid" ? { field: "password" as const } : {}) };
    }
    redirect(target);
}

/**
 * The mismatch branch's "use another account": signs this account out (revoking its token, and any
 * console impersonation in this browser) but keeps the invite cookie, then returns the sign-in page
 * with `next=/invite`.
 */
export async function signOutForInviteAction(locale: string): Promise<{ redirectTo: string }> {
    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    const revokeSession = async () => {
        if (session === null) return;
        try {
            await bearerApiServer({ token: session.token }).admin.POST("/api/v1/staff/auth/logout", {});
        } catch {
            /** Best effort: the cookie is cleared either way. */
        }
    };
    await Promise.all([revokeSession(), revokeImpersonation(impersonation)]);
    clearSession(await cookies());
    return {
        redirectTo: getPathname({
            href: accountRoutes.login.generate(undefined, { next: accountRoutes.invite.generate() }),
            locale,
            shop: null,
        }),
    };
}

/** Accepts a pending invitation from the shop list (`POST /staff/invitations/:id/accept`). */
export async function acceptInviteByIdAction(id: number, locale: string): Promise<ActionResult> {
    const session = await getSession();
    if (session === null) return { ok: false, error: "signed_out" };
    if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: "E_INVITATION_NOT_FOUND" };
    try {
        const api = bearerApiServer({ token: session.token, locale });
        const { data } = await api.admin.POST("/api/v1/staff/invitations/{id}/accept", { params: { path: { id } } });
        const slug = data?.data.shop.slug;
        if (!slug) return { ok: false, error: "failed" };
        writeLastShop(await cookies(), slug);
        return { ok: true, error: null, redirectTo: dashboardOf(slug, locale) };
    } catch (err) {
        return { ok: false, error: codeOf(err) };
    }
}

/** Declines a pending invitation from the shop list (`POST /staff/invitations/:id/decline`). */
export async function declineInviteAction(id: number, locale: string): Promise<ActionResult> {
    const session = await getSession();
    if (session === null) return { ok: false, error: "signed_out" };
    if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, error: "E_INVITATION_NOT_FOUND" };
    try {
        const api = bearerApiServer({ token: session.token, locale });
        await api.admin.POST("/api/v1/staff/invitations/{id}/decline", { params: { path: { id } } });
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: codeOf(err) };
    }
}

/**
 * Leaves `slug` from the shop list (`POST /admin/team/leave` in that shop). Any member may leave,
 * staff included, so this lives outside the shop's admin-only team settings; the API refuses the
 * last owner (`E_LAST_OWNER`) under its owner lock. A last-shop hint naming the shop is dropped.
 */
export async function leaveShopAction(slug: string, locale: string): Promise<ActionResult> {
    const session = await getSession();
    if (session === null) return { ok: false, error: "signed_out" };
    if (!isShopSlug(slug)) return { ok: false, error: "failed" };
    try {
        const api = bearerApiServer({ token: session.token, locale, shop: slug });
        await api.admin.POST("/api/v1/admin/team/leave", {});
    } catch (err) {
        return { ok: false, error: codeOf(err) };
    }
    const store = await cookies();
    if (store.get(LAST_SHOP_COOKIE)?.value === slug) clearLastShop(store);
    return { ok: true, error: null };
}

export interface CreateShopState extends ActionResult {
    field?: "name" | "slug";
    /** Free addresses near a refused one. */
    suggestions?: string[];
}

/**
 * Opens a shop for the signed-in account (`POST /staff/shops`): owner membership, trial, then the
 * new shop's dashboard. `shop_kind` (empty when no tile was chosen) and `with_samples` (`1`) are the two
 * questions the site's sign-up asks too. Refusals the page explains: `E_PHONE_VERIFICATION_REQUIRED` (the verified
 * phone step), `E_SHOP_LIMIT_REACHED` (the cap, with `used` / `max`), a taken or reserved address.
 */
export async function createShopAction(_state: CreateShopState, formData: FormData): Promise<CreateShopState> {
    const locale = String(formData.get("__locale") ?? "fa") === "en" ? "en" : "fa";
    const name = String(formData.get("name") ?? "").trim();
    const slug = String(formData.get("slug") ?? "")
        .trim()
        .toLowerCase();
    if (name.length === 0) return { ok: false, error: "name_required", field: "name" };
    if (!isShopSlug(slug)) return { ok: false, error: "slug_invalid", field: "slug" };
    const session = await getSession();
    if (session === null) return { ok: false, error: "signed_out" };
    try {
        const api = bearerApiServer({ token: session.token, locale, headers: clientIpHeaders(await headers()) });
        const { data } = await api.admin.POST("/api/v1/staff/shops", {
            body: {
                name,
                slug,
                shop_kind: readShopKind(formData.get("shop_kind")),
                with_samples: formData.get("with_samples") === "1",
            },
        });
        const created = data?.data.shop.slug;
        if (!created) return { ok: false, error: "failed" };
        writeLastShop(await cookies(), created);
        return { ok: true, error: null, redirectTo: dashboardOf(created, locale) };
    } catch (err) {
        const code = codeOf(err);
        const first =
            err instanceof BackendError
                ? (err.body as { errors?: Array<{ field?: string; meta?: { suggestions?: unknown } }> } | undefined)?.errors?.[0]
                : undefined;
        const field = code.startsWith("E_SLUG_") ? "slug" : first?.field;
        const suggestions = readSuggestions(first?.meta?.suggestions);
        return {
            ok: false,
            error: code,
            ...(field === "name" || field === "slug" ? { field } : {}),
            ...(suggestions.length > 0 ? { suggestions } : {}),
            ...(metaOf(err) ? { meta: metaOf(err) } : {}),
        };
    }
}
