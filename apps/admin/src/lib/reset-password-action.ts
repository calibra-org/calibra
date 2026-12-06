"use server";

import { BackendError } from "@raayti/sdk";
import { getTranslations } from "next-intl/server";

import { staffAuthApiServer } from "#/lib/api";
import { getPathname } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";

export interface ResetPasswordState {
    ok: boolean;
    error: string | null;
    /** Locale-aware login path; the client navigates there after success (see `LoginForm` for why). */
    redirectTo?: string;
}

/** Same rule the API enforces (`password_validator.ts`): 8–128 chars with a letter and a digit. */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

/** The first error code of an API error body (`{ errors: [{ code }] }`), or `undefined`. */
function errorCode(err: BackendError): string | undefined {
    const errors = (err.body as { errors?: Array<{ code?: unknown }> } | null)?.errors;
    const code = Array.isArray(errors) ? errors[0]?.code : undefined;
    return typeof code === "string" ? code : undefined;
}

/**
 * Consumes a single-use staff reset or console owner-invite token via the account-level
 * `POST /api/v1/staff/auth/password/reset` (no shop header: both tokens are keyed on the account,
 * `docs/multi-workspace.md` §5.1). A spent, expired or foreign token is 422 `E_STAFF_RESET_INVALID`
 * → the invalid-link message. The token only ever travels from the emailed link to this action; it
 * is never stored client-side beyond the hidden form field.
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
        const api = await staffAuthApiServer(locale);
        await api.admin.POST("/api/v1/staff/auth/password/reset", { body: { token, password } });
    } catch (err) {
        if (err instanceof BackendError && err.status === 422) {
            return { ok: false, error: errorCode(err) === "E_STAFF_RESET_INVALID" ? t("invalidLink") : t("weakPassword") };
        }
        return { ok: false, error: t("failed") };
    }
    return { ok: true, error: null, redirectTo: getPathname({ href: accountRoutes.login.generate(), locale, shop: null }) };
}
