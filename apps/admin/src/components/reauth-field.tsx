"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { staffMutate } from "#/lib/queries/api-client";
import { useShopOptional } from "#/lib/shop/shop-context";
import { apiErrorCode } from "#/views/profile/errors";

/** What proves it is the account holder: the current password, or a code texted to the verified phone. */
export type ReauthProof = { kind: "password"; password: string } | { kind: "code"; code: string };

export const EMPTY_PROOF: ReauthProof = { kind: "password", password: "" };

export function proofIsEmpty(proof: ReauthProof): boolean {
    return proof.kind === "password" ? proof.password.length === 0 : proof.code.trim().length === 0;
}

/**
 * Trades a proof for a five-minute, single-use re-auth token (`POST /staff/auth/reauth`). `purpose`
 * binds the token to one decision (`ai.token`, `ai.disconnect_all`, `ai.consent:<mar_…>`,
 * `docs/mcp.md` §7.3); the API refuses it anywhere else. Plain `fetch` through the account proxy, so
 * it also works on pages without a query client (the consent page).
 */
export async function requestReauthToken(proof: ReauthProof, locale: string, purpose?: string): Promise<string> {
    const body = {
        ...(proof.kind === "password" ? { password: proof.password } : { code: proof.code.trim() }),
        ...(purpose === undefined ? {} : { purpose }),
    };
    const result = await staffMutate<{ data: { reauth_token: string } }>("POST", "auth/reauth", { locale, body });
    return result.data.reauth_token;
}

/** {@link requestReauthToken} bound to the page's locale and an optional purpose. */
export function useReauthToken(purpose?: string): (proof: ReauthProof) => Promise<string> {
    const locale = useLocale();
    return (proof) => requestReauthToken(proof, locale, purpose);
}

interface ReauthFieldProps {
    id: string;
    value: ReauthProof;
    onChange: (next: ReauthProof) => void;
    /** Whether "send a code to my phone" is offered; inside a shop it defaults to the account's verified phone. */
    hasPhone?: boolean;
}

/**
 * The proof field of a sensitive decision (`docs/multi-workspace.md`, P3-team review fixes): the
 * password, or, when the account has a verified phone, "send a code to my phone". An owner who signed
 * up by SMS and never saw their generated password can still decide.
 */
export function ReauthField({ id, value, onChange, hasPhone }: ReauthFieldProps) {
    const t = useTranslations("Reauth");
    const locale = useLocale();
    const shop = useShopOptional();
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);
    const phone = hasPhone ?? shop?.account.phone_verified === true;

    const refusal = (error: unknown): string => {
        switch (apiErrorCode(error)) {
            case "E_REAUTH_PHONE_REQUIRED":
                return t("noPhone");
            case "E_REAUTH_CODE_UNAVAILABLE":
                return t("smsUnavailable");
            case "E_TOO_MANY_REQUESTS":
                return t("tooMany");
            default:
                return t("sendFailed");
        }
    };

    const requestCode = async () => {
        setSendError(null);
        setSending(true);
        try {
            await staffMutate("POST", "auth/reauth/code", { locale });
            setSent(true);
        } catch (error) {
            setSendError(refusal(error));
        } finally {
            setSending(false);
        }
    };

    if (value.kind === "password") {
        return (
            <div className="grid gap-2">
                <Label htmlFor={id}>{t("password")}</Label>
                <Input
                    id={id}
                    type="password"
                    dir="ltr"
                    autoComplete="current-password"
                    value={value.password}
                    onChange={(event) => onChange({ kind: "password", password: event.target.value })}
                />
                {phone && (
                    <Button
                        variant="link"
                        size="sm"
                        type="button"
                        className="justify-self-start px-0"
                        onClick={() => onChange({ kind: "code", code: "" })}
                    >
                        {t("useCode")}
                    </Button>
                )}
            </div>
        );
    }
    return (
        <div className="grid gap-2">
            <Label htmlFor={id}>{t("code")}</Label>
            <div className="flex gap-2">
                <Input
                    id={id}
                    inputMode="numeric"
                    dir="ltr"
                    autoComplete="one-time-code"
                    value={value.code}
                    onChange={(event) => onChange({ kind: "code", code: event.target.value })}
                />
                <Button type="button" onClick={requestCode} isLoading={sending} disabled={sending}>
                    {sent ? t("resendCode") : t("sendCode")}
                </Button>
            </div>
            {sent && sendError === null && <p className="text-muted-foreground text-meta">{t("codeSent")}</p>}
            {sendError !== null && <p className="text-danger text-meta">{sendError}</p>}
            <Button
                variant="link"
                size="sm"
                type="button"
                className="justify-self-start px-0"
                onClick={() => onChange(EMPTY_PROOF)}
            >
                {t("usePassword")}
            </Button>
        </div>
    );
}
