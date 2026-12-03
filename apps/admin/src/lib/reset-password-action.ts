"use server";

import { BackendError } from "@raayti/sdk";
import { getTranslations } from "next-intl/server";

import { apiServer } from "#/lib/api";
import { getPathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export interface ResetPasswordState {
    ok: boolean;
    error: string | null;
    /** Locale-aware login path; the client navigates there after success (see `LoginForm` for why). */
    redirectTo?: string;
}

/** Same rule the API enforces (`password_validator.ts`): 8–128 chars with a letter and a digit. */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

/**
 * Consumes a single-use reset / owner-invite token via `POST /api/v1/auth/password/reset` through the
 * locale + tenant-pinned SDK wrapper. The token only ever travels from the emailed link to this
 * action; it is never stored client-side beyond the hidden form field.
 */
export async function resetPasswordAction(_state: ResetPasswordState, formData: FormData): Promise<ResetPasswordState> {
    const locale = (formData.get("__locale") as string | null) ?? "fa";
    const t = await getTranslations({ locale, namespace: "ResetPassword" });
    const token = formData.get("token");
    const password = formData.get("password");
    const confirm = formData.get("confirm");

    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return { ok: false, error: t("invalidLink") };
    if (typeof password !== "string" || !PASSWORD_RULE.test(password)) return { ok: false, error: t("weakPassword") };
    if (password !== confirm) return { ok: false, error: t("mismatch") };

    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/auth/password/reset", { body: { token, password } });
    } catch (err) {
        if (err instanceof BackendError && err.status === 422) return { ok: false, error: t("invalidLink") };
        return { ok: false, error: t("failed") };
    }
    return { ok: true, error: null, redirectTo: getPathname({ href: routes.login.generate(), locale }) };
}
