"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { loginWithOtpAction, type OtpLoginState } from "#/lib/auth-actions";

/** The API lets a phone ask for another code after a minute (`otp_service` budgets). */
const RESEND_AFTER_SECONDS = 60;

const initialState: OtpLoginState = { ok: false, error: null, step: "phone", phone: "" };

/** Seconds left before a resend of the code sent at `sentAt` (epoch ms); 0 once allowed. */
function useResendCountdown(sentAt: number | undefined): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (sentAt === undefined) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [sentAt]);
    if (sentAt === undefined) return 0;
    const elapsed = Math.max(0, Math.floor((now - sentAt) / 1000));
    return Math.max(0, RESEND_AFTER_SECONDS - elapsed);
}

/**
 * The admin's mobile sign-in (P8.5): number → 6-digit code → dashboard. Owners only; the API texts
 * a code only to a live owner of this shop and answers the same for any other number, so the copy
 * after "send" is conditional on purpose. Works without JS (plain form posts to the server action);
 * the code field takes Persian or Latin digits and offers SMS autofill (`one-time-code`).
 */
export function PhoneLoginForm({ locale, next }: { locale: string; next: string }) {
    const t = useTranslations("Login");
    const [state, formAction, pending] = useActionState(loginWithOtpAction, initialState);
    /** A successful sign-in keeps the button busy until the page has moved on. */
    const submitting = pending || state.ok;
    const onCodeStep = state.step === "code";
    const secondsLeft = useResendCountdown(onCodeStep ? state.sentAt : undefined);
    const codeRef = useRef<HTMLInputElement>(null);

    /** Moving to the code step (or a resend) puts the caret in the code field. */
    useEffect(() => {
        if (onCodeStep) codeRef.current?.focus();
    }, [onCodeStep, state.sentAt]);

    /** Client-side navigation after success — see the `redirectTo` note on `loginAction`. */
    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state.ok, state.redirectTo]);

    const shownPhone = locale === "fa" ? toPersianDigits(state.phone) : state.phone;
    const errorId = "login-phone-error";
    const codeSentId = "login-code-sent";
    /** The code field announces which number the code went to, then the error when there is one. */
    const codeDescribedBy = state.error !== null ? `${codeSentId} ${errorId}` : codeSentId;

    return (
        <form action={formAction} className="flex flex-col gap-5" noValidate>
            <input type="hidden" name="__locale" value={locale} />
            <input type="hidden" name="next" value={next} />

            {onCodeStep ? (
                <>
                    <input type="hidden" name="phone" value={state.phone} />
                    <input type="hidden" name="sent_at" value={state.sentAt ?? ""} />
                    <p id={codeSentId} className="text-muted-foreground text-ui">
                        {t("codeSent", { phone: `⁦${shownPhone}⁩` })}
                    </p>
                    <div className="flex flex-col gap-1.5 text-ui">
                        <Label htmlFor="login-code">{t("code")}</Label>
                        <Input
                            ref={codeRef}
                            id="login-code"
                            name="code"
                            type="text"
                            dir="ltr"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            required
                            aria-invalid={state.error !== null}
                            aria-describedby={codeDescribedBy}
                            className="text-center tabular-nums"
                        />
                    </div>
                </>
            ) : (
                <div className="flex flex-col gap-1.5 text-ui">
                    <Label htmlFor="login-phone">{t("mobile")}</Label>
                    <Input
                        id="login-phone"
                        name="phone"
                        type="tel"
                        dir="ltr"
                        inputMode="tel"
                        autoComplete="tel"
                        required
                        defaultValue={state.phone}
                        placeholder={t("mobilePlaceholder")}
                        aria-invalid={state.error !== null}
                        aria-describedby={state.error !== null ? errorId : undefined}
                    />
                </div>
            )}

            {state.error !== null && (
                <p id={errorId} role="alert" className="text-danger text-ui">
                    {state.error}
                </p>
            )}

            {onCodeStep ? (
                <div className="flex flex-col gap-3">
                    <Button
                        variant="primary"
                        size="lg"
                        type="submit"
                        name="intent"
                        value="verify"
                        className="w-full"
                        disabled={submitting}
                    >
                        {submitting ? "…" : t("verify")}
                    </Button>
                    <div className="flex items-center justify-between gap-2 text-ui">
                        <Button
                            variant="ghost"
                            size="md"
                            type="submit"
                            name="intent"
                            value="edit"
                            formNoValidate
                            className="pointer-coarse:h-11"
                            disabled={pending}
                        >
                            {t("editNumber")}
                        </Button>
                        <Button
                            variant="ghost"
                            size="md"
                            type="submit"
                            name="intent"
                            value="request"
                            formNoValidate
                            className="pointer-coarse:h-11"
                            // oxlint-disable-next-line raayti/disabled-says-why -- the label itself counts down to when a new code can be asked for
                            disabled={pending || secondsLeft > 0}
                        >
                            {secondsLeft > 0
                                ? t("resendIn", { seconds: locale === "fa" ? toPersianDigits(String(secondsLeft)) : secondsLeft })
                                : t("resend")}
                        </Button>
                    </div>
                </div>
            ) : (
                // oxlint-disable-next-line raayti/single-primary-action -- the phone step and the code step never render together: this is the phone step's only action
                <Button
                    variant="primary"
                    size="lg"
                    type="submit"
                    name="intent"
                    value="request"
                    className="mt-1 w-full"
                    disabled={pending}
                >
                    {pending ? "…" : t("sendCode")}
                </Button>
            )}
        </form>
    );
}
