"use client";

import { Check, MessageSquareText, PencilLine, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from "react";

import { requestOtp, verifyOtp } from "#/actions/auth";
import { mergeRecentlyViewed } from "#/actions/recently-viewed";
import { formatNumber, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { normalizeIranMobile } from "#/lib/phone";
import { clearRecent, readRecent, toMergeItems } from "#/lib/recently-viewed";
import { routes } from "#/lib/routes";
import { nextFromSearch } from "#/lib/safe-next";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button, ButtonLink } from "../ui/button";
import { Input } from "../ui/field";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

import { useLoginIntent } from "./login-intent";
import { OTP_LENGTH, OtpCodeField } from "./otp-code-field";

/** Seconds before "send again" unlocks. */
export const RESEND_SECONDS = 60;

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
 * shopper continues to `next` (by default the page's own `?next=`, read when the code is verified, so
 * the sign-in page stays in the cached shell).
 */
export function OtpLogin({ next, devInboxUrl }: { next?: string; devInboxUrl?: string | null }) {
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
    const phoneField = useRef<HTMLInputElement>(null);
    const intent = useLoginIntent();

    /** With a mouse the only field is ready to type in; a phone's keyboard waits for a tap. */
    useEffect(() => {
        if (window.matchMedia("(pointer: fine)").matches) phoneField.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    useEffect(() => {
        if (sentTo) firstSlot.current?.focus();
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
                router.replace(next ?? nextFromSearch(window.location.search));
                router.refresh();
            } else {
                setError(result.error);
                setCode("");
                firstSlot.current?.focus();
            }
        });
    };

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
            <form onSubmit={onPhone} noValidate className="flex flex-col gap-5">
                <LoginHeading title={t("title")}>{tb(`intro.${intent}`)}</LoginHeading>
                <div className="flex flex-col gap-2">
                    <label htmlFor="otp-phone" className="text-body font-bold text-foreground">
                        {tb("phoneLabel")}
                    </label>
                    <div dir="ltr" className="relative">
                        <Smartphone
                            aria-hidden="true"
                            className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            ref={phoneField}
                            id="otp-phone"
                            name="phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            enterKeyHint="go"
                            required
                            value={phone}
                            onChange={(event) => {
                                setPhone(event.target.value);
                                if (error) setError(null);
                            }}
                            placeholder={t("phonePlaceholder")}
                            className="h-14 px-12 text-start text-title font-bold tabular-nums placeholder:font-normal"
                            invalid={Boolean(error)}
                            aria-describedby={error ? "otp-phone-message" : undefined}
                        />
                        {normalizeIranMobile(phone) ? (
                            <Check
                                aria-hidden="true"
                                className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-success-ink"
                            />
                        ) : null}
                    </div>
                    {error ? (
                        <p id="otp-phone-message" role="alert" className="text-body-sm text-danger-ink">
                            {error}
                        </p>
                    ) : null}
                </div>
                <div className="flex flex-col gap-2">
                    <Button type="submit" size="lg" block loading={sending}>
                        {sending ? t("sending") : tb("continue")}
                    </Button>
                    {intent === "checkout" ? (
                        <ButtonLink href={routes.checkout.start.generate()} variant="ghost" size="lg" block>
                            {tb("asGuest")}
                        </ButtonLink>
                    ) : null}
                </div>
                {devInboxUrl ? <DevInbox url={devInboxUrl} /> : null}
            </form>
        );
    }

    const describedBy = error ? "otp-code-error otp-code-hint" : "otp-code-hint";
    return (
        <form onSubmit={onCode} noValidate className="flex flex-col gap-5">
            <LoginHeading title={tb("codeTitle")}>
                {tb("codeSentTo")}{" "}
                <bdi dir="ltr" className="font-bold text-foreground tabular-nums">
                    {localDigits(sentTo, locale)}
                </bdi>{" "}
                <button
                    type="button"
                    onClick={() => {
                        setSentTo(null);
                        setCode("");
                        setError(null);
                    }}
                    className={cn(
                        "inline-flex items-center gap-1 rounded-control px-1 align-middle font-bold text-accent-ink hover:underline",
                        FOCUS_RING,
                    )}
                >
                    <PencilLine aria-hidden="true" className="size-4" />
                    {t("changePhone")}
                </button>
            </LoginHeading>
            <div className="flex flex-col gap-2">
                <label htmlFor="otp-code" className="sr-only">
                    {t("code")}
                </label>
                <OtpCodeField
                    id="otp-code"
                    inputRef={firstSlot}
                    value={code}
                    onValueChange={(value) => {
                        setCode(value);
                        if (error) setError(null);
                    }}
                    onComplete={(value) => {
                        setCode(value);
                        verify(value);
                    }}
                    disabled={verifying}
                    invalid={Boolean(error)}
                    describedBy={describedBy}
                    listening={sentTo !== null}
                />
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

/** The step's own title and one line about it: the page always says what it wants right now. */
function LoginHeading({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-2">
            <h1 className="font-heading text-display font-bold text-foreground">{title}</h1>
            <p className="min-h-[3.375rem] text-body text-pretty text-muted-foreground">{children}</p>
        </div>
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
