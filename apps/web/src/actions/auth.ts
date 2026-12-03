"use server";

import { getLocale, getTranslations } from "next-intl/server";
import { refresh } from "next/cache";

import { applyPendingFavorite } from "#/actions/lists";
import { type ActionResult, fail, invalid, ok } from "#/actions/result";
import { applyPendingReviewVote } from "#/actions/reviews";
import { apiServer } from "#/lib/api";
import { cartItemCount } from "#/lib/cart";
import { redirect } from "#/lib/i18n/navigation";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";
import { routes } from "#/lib/routes";
import { cartToken, clearSession, setSession } from "#/lib/session";

/** Ask the API to text a one-time code. Returns the normalized phone and the code's lifetime. */
export async function requestOtp(rawPhone: string): Promise<ActionResult<{ phone: string; expiresIn: number }>> {
    const phone = normalizeIranMobile(rawPhone);
    if (!phone) {
        const t = await getTranslations("auth");
        return invalid(t("invalidPhone"), "phone", "E_PHONE");
    }
    try {
        const api = await apiServer();
        const { data } = await api.storefront.POST("/api/v1/auth/otp/request", { body: { identifier: phone, channel: "sms" } });
        return ok({ phone, expiresIn: data?.data.expires_in ?? 300 });
    } catch (error) {
        return fail(error, "auth");
    }
}

/**
 * Verify the code, store the bearer token in the httpOnly session cookie, then touch the cart once
 * so the API merges any guest cart into the shopper's own (and clears the guest cookie). Returns how
 * many units the guest cart brought along, so the UI can say "we kept your cart".
 */
export async function verifyOtp(phone: string, rawCode: string): Promise<ActionResult<{ guestItems: number }>> {
    try {
        const api = await apiServer();
        let guestItems = 0;
        if (await cartToken()) {
            try {
                const { data: guest } = await api.storefront.GET("/api/v1/cart");
                guestItems = cartItemCount(guest?.data);
            } catch {
                guestItems = 0;
            }
        }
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
        /** A heart the shopper tapped as a guest (which sent them here) lands on their list now. */
        await applyPendingFavorite();
        /** Likewise a review vote they pressed as a guest. */
        await applyPendingReviewVote();
        refresh();
        return ok({ guestItems });
    } catch (error) {
        return fail(error, "auth");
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
    redirect({ href: routes.home.generate(), locale });
}
