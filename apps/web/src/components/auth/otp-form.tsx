"use client";

import { MessageSquareText, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState, useTransition } from "react";

import { requestOtp, verifyOtp } from "#/actions/auth";
import { Button } from "#/components/ui/button";
import { Field, Input } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";
import { localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";

const RESEND_SECONDS = 60;

/**
 * Two-step phone sign-in: number → SMS code. New numbers get an account automatically. After
 * verifying, the shopper continues to `next` (checkout, account, …) with their guest cart merged.
 */
export function OtpForm({
    next,
    devInboxUrl,
    compact = false,
}: {
    next: string;
    devInboxUrl?: string | null;
    compact?: boolean;
}) {
    const t = useTranslations("auth");
    const locale = useLocale();
    const router = useRouter();
    const [phone, setPhone] = useState("");
    const [sentTo, setSentTo] = useState<string | null>(null);
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const [pending, startTransition] = useTransition();

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    const send = (value: string) => {
        setError(null);
        startTransition(async () => {
            const result = await requestOtp(value);
            if (result.ok) {
                setSentTo(result.data.phone);
                setCooldown(RESEND_SECONDS);
            } else setError(result.error);
        });
    };

    const onPhone = (event: FormEvent) => {
        event.preventDefault();
        send(phone);
    };

    const onCode = (event: FormEvent) => {
        event.preventDefault();
        if (!sentTo) return;
        setError(null);
        startTransition(async () => {
            const result = await verifyOtp(sentTo, code);
            if (result.ok) {
                router.replace(next);
                router.refresh();
            } else setError(result.error);
        });
    };

    return (
        <div className="space-y-5">
            {sentTo === null ? (
                <form onSubmit={onPhone} className="space-y-4">
                    <Field label={t("phone")} htmlFor="otp-phone">
                        <div className="relative">
                            <Smartphone
                                aria-hidden="true"
                                className="pointer-events-none absolute start-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
                            />
                            <Input
                                id="otp-phone"
                                name="phone"
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                dir="ltr"
                                required
                                value={phone}
                                onChange={(event) => setPhone(event.target.value)}
                                placeholder={t("phonePlaceholder")}
                                className="ps-11 text-start"
                                aria-invalid={error ? true : undefined}
                            />
                        </div>
                    </Field>
                    <Button type="submit" size={compact ? "md" : "lg"} className="w-full" loading={pending}>
                        {pending ? t("sending") : t("sendCode")}
                    </Button>
                </form>
            ) : (
                <form onSubmit={onCode} className="space-y-4">
                    <p className="text-sm text-muted-foreground">{t("codeSentTo", { phone: localDigits(sentTo, locale) })}</p>
                    <Field label={t("code")} htmlFor="otp-code">
                        <Input
                            id="otp-code"
                            name="code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            dir="ltr"
                            required
                            maxLength={8}
                            value={code}
                            onChange={(event) => setCode(event.target.value)}
                            className="text-center text-xl tracking-[0.5em]"
                            aria-invalid={error ? true : undefined}
                        />
                    </Field>
                    <Button type="submit" size={compact ? "md" : "lg"} className="w-full" loading={pending}>
                        {pending ? t("verifying") : t("verify")}
                    </Button>
                    <div className="flex items-center justify-between text-sm">
                        <button
                            type="button"
                            onClick={() => {
                                setSentTo(null);
                                setCode("");
                            }}
                            className="font-semibold text-accent hover:underline"
                        >
                            {t("changePhone")}
                        </button>
                        <button
                            type="button"
                            disabled={cooldown > 0 || pending}
                            onClick={() => send(sentTo)}
                            className="font-semibold text-accent hover:underline disabled:text-muted-foreground disabled:no-underline"
                        >
                            {cooldown > 0 ? t("resendIn", { seconds: localDigits(cooldown, locale) }) : t("resend")}
                        </button>
                    </div>
                </form>
            )}
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {devInboxUrl ? (
                <Notice tone="warning" className="flex gap-2">
                    <MessageSquareText aria-hidden="true" className="mt-1 size-4 shrink-0" />
                    <span>
                        {t("devHint")}{" "}
                        <a
                            href={devInboxUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-bold break-all text-accent underline"
                            dir="ltr"
                        >
                            {devInboxUrl}
                        </a>
                    </span>
                </Notice>
            ) : null}
        </div>
    );
}
