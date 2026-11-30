"use client";

import { OTPField } from "@base-ui/react/otp-field";
import { MessageSquareText, PencilLine, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";

import { requestOtp, verifyOtp } from "#/actions/auth";
import { mergeRecentlyViewed } from "#/actions/recently-viewed";
import { formatNumber, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";
import { clearRecent, readRecent, toMergeItems } from "#/lib/recently-viewed";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { Input } from "../ui/field";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/** Seconds before "send again" unlocks. */
export const RESEND_SECONDS = 60;
/** Digits in the API's one-time code. */
export const OTP_LENGTH = 6;

/** `m:ss` for the resend countdown, in the locale's digits. Pure. */
export function resendClock(seconds: number, locale: string): string {
    const safe = Math.max(0, Math.trunc(seconds));
    const m = Math.floor(safe / 60);
    const s = String(safe % 60).padStart(2, "0");
    return localDigits(`${m}:${s}`, locale);
}

/**
 * Two-step phone sign-in: number → the six-digit code in separate slots (Base UI OTP Field: paste,
 * autofill from SMS, arrow keys), submitted as soon as the last digit lands. New numbers get an
 * account automatically. The resend link counts down; "edit number" goes back. After verifying, the
 * guest's recently viewed products move to the account, a kept guest cart is announced, and the
 * shopper continues to `next`.
 */
export function OtpLogin({ next, devInboxUrl }: { next: string; devInboxUrl?: string | null }) {
    const t = useTranslations("auth");
    const tb = useTranslations("bazaar.auth");
    const locale = useLocale();
    const router = useRouter();
    const toast = useToast();
    const run = useActionRunner();
    const [phone, setPhone] = useState("");
    const [sentTo, setSentTo] = useState<string | null>(null);
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const [sending, startSending] = useTransition();
    const [verifying, startVerifying] = useTransition();
    const firstSlot = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    useEffect(() => {
        if (sentTo) firstSlot.current?.focus();
    }, [sentTo]);

    /**
     * WebOTP (Chrome on Android): once a code is on its way, offer to read it from the incoming SMS
     * and submit it, no typing. It only resolves for an SMS whose last line binds the code to this
     * origin (`@shop.example #123456`); everywhere else the field's `autocomplete="one-time-code"`
     * (iOS keyboard suggestion) does the job. Leaving the step aborts the request.
     */
    const verifyRef = useRef<(value: string) => void>(() => undefined);
    useEffect(() => {
        if (!sentTo || typeof window === "undefined" || !("OTPCredential" in window)) return;
        const controller = new AbortController();
        const request = { otp: { transport: ["sms"] }, signal: controller.signal } as CredentialRequestOptions;
        navigator.credentials
            .get(request)
            .then((credential) => {
                const value = asciiDigits((credential as { code?: string } | null)?.code ?? "");
                if (value.length !== OTP_LENGTH) return;
                setCode(value);
                verifyRef.current(value);
            })
            .catch(() => undefined);
        return () => controller.abort();
    }, [sentTo]);

    const send = (value: string) => {
        setError(null);
        if (!normalizeIranMobile(value)) {
            setError(t("invalidPhone"));
            return;
        }
        startSending(async () => {
            const result = await run(() => requestOtp(value));
            if (result.ok) {
                setSentTo(result.data.phone);
                setCode("");
                setCooldown(RESEND_SECONDS);
            } else setError(result.error);
        });
    };

    const verify = (value: string) => {
        if (!sentTo || value.length < OTP_LENGTH) return;
        setError(null);
        startVerifying(async () => {
            const result = await run(() => verifyOtp(sentTo, value));
            if (result.ok) {
                const recent = readRecent();
                if (recent.length > 0 && (await mergeRecentlyViewed(toMergeItems(recent)).catch(() => false))) clearRecent();
                if (result.data.guestItems > 0) {
                    toast({
                        tone: "success",
                        title: t("cartMerged", {
                            count: result.data.guestItems,
                            formatted: formatNumber(result.data.guestItems, locale),
                        }),
                    });
                }
                router.replace(next);
                router.refresh();
            } else {
                setError(result.error);
                setCode("");
                firstSlot.current?.focus();
            }
        });
    };

    useEffect(() => {
        verifyRef.current = verify;
    });

    const onPhone = (event: FormEvent) => {
        event.preventDefault();
        send(phone);
    };
    const onCode = (event: FormEvent) => {
        event.preventDefault();
        verify(code);
    };

    if (sentTo === null) {
        return (
            <form onSubmit={onPhone} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="otp-phone" className="text-body-sm font-bold text-foreground">
                        {tb("phoneLabel")}
                    </label>
                    <div className="relative">
                        <Smartphone
                            aria-hidden="true"
                            className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            id="otp-phone"
                            name="phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            enterKeyHint="go"
                            dir="ltr"
                            required
                            value={phone}
                            onChange={(event) => setPhone(event.target.value)}
                            placeholder={t("phonePlaceholder")}
                            className="h-12 ps-11 text-start text-title-sm tracking-wide tabular-nums"
                            invalid={Boolean(error)}
                            aria-describedby={error ? "otp-phone-message" : undefined}
                        />
                    </div>
                    {error ? (
                        <p id="otp-phone-message" role="alert" className="text-body-sm text-danger-ink">
                            {error}
                        </p>
                    ) : null}
                </div>
                <Button type="submit" size="lg" block loading={sending}>
                    {sending ? t("sending") : tb("continue")}
                </Button>
                {devInboxUrl ? <DevInbox url={devInboxUrl} /> : null}
            </form>
        );
    }

    const describedBy = error ? "otp-code-error otp-code-hint" : "otp-code-hint";
    return (
        <form onSubmit={onCode} noValidate className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
                <span>
                    {tb("codeSentTo")}{" "}
                    <bdi dir="ltr" className="font-bold text-foreground tabular-nums">
                        {localDigits(sentTo, locale)}
                    </bdi>
                </span>
                <button
                    type="button"
                    onClick={() => {
                        setSentTo(null);
                        setCode("");
                        setError(null);
                    }}
                    className={cn(
                        "inline-flex items-center gap-1 rounded-control px-1 font-bold text-accent-ink hover:underline",
                        FOCUS_RING,
                    )}
                >
                    <PencilLine aria-hidden="true" className="size-4" />
                    {t("changePhone")}
                </button>
            </div>
            <div className="flex flex-col gap-2">
                <label htmlFor="otp-code" className="text-body-sm font-bold text-foreground">
                    {t("code")}
                </label>
                <OTPField.Root
                    id="otp-code"
                    length={OTP_LENGTH}
                    value={code}
                    onValueChange={(value) => {
                        setCode(value);
                        if (error) setError(null);
                    }}
                    validationType="none"
                    inputMode="numeric"
                    normalizeValue={asciiDigits}
                    onValueComplete={verify}
                    disabled={verifying}
                    aria-describedby={describedBy}
                    dir="ltr"
                    className="grid grid-cols-6 gap-2"
                >
                    {Array.from({ length: OTP_LENGTH }, (_, index) => (
                        <OTPField.Input
                            key={index}
                            ref={index === 0 ? firstSlot : undefined}
                            aria-label={index === 0 ? undefined : tb("digitOf", { index: index + 1, total: OTP_LENGTH })}
                            className={cn(
                                "h-13 w-full rounded-control border-2 bg-field text-center text-title font-bold text-foreground tabular-nums transition-colors outline-none",
                                "focus:border-accent-ink focus:ring-2 focus:ring-ring",
                                error ? "border-danger" : "border-border-strong data-filled:border-foreground/40",
                                "disabled:opacity-60",
                            )}
                        />
                    ))}
                </OTPField.Root>
                {error ? (
                    <p id="otp-code-error" role="alert" className="text-body-sm text-danger-ink">
                        {error}
                    </p>
                ) : null}
                <p id="otp-code-hint" className="text-body-sm text-muted-foreground">
                    {cooldown > 0 ? (
                        <span aria-live="off">{tb("resendIn", { time: resendClock(cooldown, locale) })}</span>
                    ) : (
                        <button
                            type="button"
                            disabled={sending}
                            onClick={() => send(sentTo)}
                            className={cn(
                                "rounded-control px-0.5 font-bold text-accent-ink hover:underline disabled:opacity-60",
                                FOCUS_RING,
                            )}
                        >
                            {sending ? t("sending") : t("resend")}
                        </button>
                    )}
                </p>
            </div>
            <Button type="submit" size="lg" block loading={verifying} disabled={code.length < OTP_LENGTH}>
                {verifying ? t("verifying") : t("verify")}
            </Button>
            {devInboxUrl ? <DevInbox url={devInboxUrl} /> : null}
        </form>
    );
}

/** Dev / demo shops only: where the mock SMS gateway shows the code. */
function DevInbox({ url }: { url: string }) {
    const t = useTranslations("auth");
    return (
        <Notice tone="info" live={false} icon={MessageSquareText}>
            {t("devHint")}{" "}
            <a href={url} target="_blank" rel="noreferrer" className="font-bold break-all text-accent-ink underline" dir="ltr">
                {url}
            </a>
        </Notice>
    );
}
