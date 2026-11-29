"use server";

import { getLocale, getTranslations } from "next-intl/server";
import { refresh } from "next/cache";

import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import { redirect } from "#/lib/i18n/navigation";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";
import { clearSession, setSession } from "#/lib/session";

/** Ask the API to text a one-time code. Returns the normalized phone and the code's lifetime. */
export async function requestOtp(rawPhone: string): Promise<ActionResult<{ phone: string; expiresIn: number }>> {
    const phone = normalizeIranMobile(rawPhone);
    if (!phone) {
        const t = await getTranslations("auth");
        return { ok: false, error: t("invalidPhone"), code: "E_PHONE", field: "phone" };
    }
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/auth/otp/request", { body: { identifier: phone, channel: "sms" } });
        return ok({ phone, expiresIn: data?.data.expires_in ?? 300 });
    } catch (error) {
        return fail(error);
    }
}

/**
 * Verify the code, store the bearer token in the httpOnly session cookie, then touch the cart once
 * so the API merges any guest cart into the shopper's own (and clears the guest cookie).
 */
export async function verifyOtp(phone: string, rawCode: string): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/auth/otp/verify", {
            body: { identifier: phone, code: asciiDigits(rawCode) },
        });
        const token = data!.data.token;
        await setSession(token.value, token.expires_at);
        try {
            const authed = await apiServer();
            await authed.storefront.GET("/api/v1/cart");
        } catch {
            /** A merge hiccup must not block sign-in; the next cart request retries it. */
        }
        refresh();
        return ok(null);
    } catch (error) {
        return fail(error);
    }
}

/** Revoke the token on the API, drop the cookie, and go home. */
export async function logout(): Promise<void> {
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/auth/logout");
    } catch {
        /** An already-expired token is fine — the cookie is cleared either way. */
    }
    await clearSession();
    const locale = await getLocale();
    redirect({ href: "/", locale });
}
