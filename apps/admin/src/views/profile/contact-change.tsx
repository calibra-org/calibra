"use client";

import { toEnglishDigits } from "@raayti/shared/digits";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { refreshSessionIdentityAction } from "#/lib/auth-actions";
import { type AdminProfile, type ContactKind, useConfirmContactChange, useRequestContactChange } from "#/lib/queries/profile";

import { apiErrorCode, apiErrorField } from "./errors";

interface ContactChangeProps {
    kind: ContactKind;
    /**
     * The account's current, unverified address. Prefills the field so the same two steps verify it
     * in place (the API accepts the current address while it is unverified); it can still be edited.
     */
    current?: string | null;
    /** Called with the updated account once the new address is confirmed. */
    onDone?: (account: AdminProfile) => void;
    onCancel?: () => void;
}

/**
 * The two-step email or phone change (`POST /staff/me/{kind}` then `/confirm`): the new address and
 * the current password, then the code sent to the new address. Used on the account page and as the
 * verified-phone step of creating a shop. The new address only replaces the old one once confirmed,
 * and it applies to every shop the person belongs to. With `current` it verifies the address the
 * account already has.
 */
export function ContactChange({ kind, current, onDone, onCancel }: ContactChangeProps) {
    const t = useTranslations("Profile.contact");
    const id = useId();
    const request = useRequestContactChange();
    const confirm = useConfirmContactChange();
    const [step, setStep] = useState<"address" | "code">("address");
    const verifying = Boolean(current);
    const [value, setValue] = useState(current ?? "");
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);

    const normalized = (): string | null => {
        if (kind === "phone") return normalizeIranianMobile(value);
        const email = value.trim().toLowerCase();
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
    };

    const sendCode = async () => {
        setError(null);
        const address = normalized();
        if (address === null) {
            setError(t(`${kind}.invalid`));
            return;
        }
        if (password.length === 0) {
            setError(t("errors.password"));
            return;
        }
        try {
            await request.mutateAsync({ kind, value: address, current_password: password });
            setValue(address);
            setStep("code");
        } catch (failure) {
            setError(requestError(failure));
        }
    };

    const requestError = (failure: unknown): string => {
        const field = apiErrorField(failure);
        if (field === "current_password" || apiErrorCode(failure) === "E_REAUTH_FAILED") return t("errors.wrongPassword");
        if (field === kind) return t(`${kind}.taken`);
        if (apiErrorCode(failure) === "E_TOO_MANY_REQUESTS") return t("errors.tooMany");
        return t("errors.send");
    };

    const confirmCode = async () => {
        setError(null);
        const digits = toEnglishDigits(code).replace(/\D/g, "");
        if (digits.length === 0) {
            setError(t("errors.code"));
            return;
        }
        try {
            const { data } = await confirm.mutateAsync({ kind, value, code: digits });
            if (kind === "email") {
                await refreshSessionIdentityAction({
                    email: data.email ?? "",
                    displayName: data.display_name ?? data.email ?? `#${data.id}`,
                });
            }
            onDone?.(data);
        } catch (failure) {
            setError(
                apiErrorField(failure) === "code" || apiErrorCode(failure) === "E_CODE_INVALID"
                    ? t("errors.code")
                    : t("errors.confirm"),
            );
        }
    };

    if (step === "code") {
        return (
            <div className="grid gap-3 rounded-md bg-inset p-3 sm:max-w-md">
                <p className="text-muted-foreground text-ui">
                    {t("codeSentTo")} <bdi dir="ltr">{value}</bdi>
                </p>
                <div className="grid gap-2">
                    <Label htmlFor={`${id}-code`}>{t("code")}</Label>
                    <Input
                        id={`${id}-code`}
                        inputMode="numeric"
                        dir="ltr"
                        autoComplete="one-time-code"
                        value={code}
                        onChange={(event) => setCode(event.target.value)}
                        aria-invalid={error !== null}
                    />
                </div>
                {error !== null && <p className="text-danger text-meta">{error}</p>}
                <div className="flex flex-wrap gap-2">
                    <Button onClick={confirmCode} isLoading={confirm.isPending} disabled={confirm.isPending}>
                        {t("confirm")}
                    </Button>
                    <Button variant="ghost" onClick={() => setStep("address")}>
                        {t("back")}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="grid gap-3 rounded-md bg-inset p-3 sm:max-w-md">
            <div className="grid gap-2">
                <Label htmlFor={`${id}-value`}>{verifying ? t(`${kind}.label`) : t(`${kind}.new`)}</Label>
                <Input
                    id={`${id}-value`}
                    type={kind === "email" ? "email" : "tel"}
                    dir="ltr"
                    autoComplete={kind === "email" ? "email" : "tel"}
                    placeholder={kind === "phone" ? t("phone.placeholder") : undefined}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    aria-describedby={verifying ? `${id}-verify-hint` : undefined}
                />
                {verifying && (
                    <p id={`${id}-verify-hint`} className="text-muted-foreground text-meta">
                        {t(`${kind}.verifyHint`)}
                    </p>
                )}
            </div>
            <div className="grid gap-2">
                <Label htmlFor={`${id}-password`}>{t("password")}</Label>
                <Input
                    id={`${id}-password`}
                    type="password"
                    dir="ltr"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                />
            </div>
            {error !== null && <p className="text-danger text-meta">{error}</p>}
            <div className="flex flex-wrap gap-2">
                <Button onClick={sendCode} isLoading={request.isPending} disabled={request.isPending}>
                    {t("sendCode")}
                </Button>
                {onCancel && (
                    <Button variant="ghost" onClick={onCancel}>
                        {t("cancel")}
                    </Button>
                )}
            </div>
        </div>
    );
}
