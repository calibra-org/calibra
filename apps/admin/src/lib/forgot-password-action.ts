"use server";

import { getTranslations } from "next-intl/server";

import { staffAuthApiServer } from "#/lib/api";

export interface ForgotPasswordState {
    ok: boolean;
    error: string | null;
}

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Requests a staff password-reset email via the account-level `POST /api/v1/staff/auth/password/forgot`
 * (no shop header: the account is global, `docs/multi-workspace.md` §5.1). The browser's IP is
 * forwarded so the API's limits count this visitor. The API answers the same `202` for known and
 * unknown addresses, so the form always shows the neutral "check your inbox" message on success.
 */
export async function forgotPasswordAction(_state: ForgotPasswordState, formData: FormData): Promise<ForgotPasswordState> {
    const locale = (formData.get("__locale") as string | null) ?? "fa";
    const t = await getTranslations({ locale, namespace: "ForgotPassword" });
    const email = formData.get("email");
    if (typeof email !== "string" || !EMAIL_RULE.test(email.trim())) return { ok: false, error: t("invalidEmail") };

    try {
        const api = await staffAuthApiServer(locale);
        await api.admin.POST("/api/v1/staff/auth/password/forgot", { body: { email: email.trim() } });
    } catch {
        return { ok: false, error: t("failed") };
    }
    return { ok: true, error: null };
}
