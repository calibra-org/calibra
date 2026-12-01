"use client";

import { MessageSquareText, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState, useTransition } from "react";

import { requestOtp, verifyOtp } from "#/actions/auth";
import { mergeRecentlyViewed } from "#/actions/recently-viewed";
import { Button } from "#/components/ui/button";
import { Field, Input } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { formatNumber, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { normalizeIranMobile } from "#/lib/phone";
import { clearRecent, readRecent, toMergeItems } from "#/lib/recently-viewed";
import { nextFromSearch } from "#/lib/safe-next";
import { useActionRunner } from "#/lib/use-action";

const RESEND_SECONDS = 60;

/**
 * Two-step phone sign-in: number → SMS code. New numbers get an account automatically. After
 * verifying, the shopper continues to `next` (checkout, account, …; by default the page's own `?next=`,
 * read when the code is verified) with their guest cart merged.
 */
export function OtpForm({
    next,
    devInboxUrl,
    compact = false,
}: {
    next?: string;
    devInboxUrl?: string | null;
    compact?: boolean;
}) {
    const t = useTranslations("auth");
    const locale = useLocale();
    const router = useRouter();
    const toast = useToast();
    const run = useActionRunner();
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
        if (!normalizeIranMobile(value)) {
            setError(t("invalidPhone"));
            return;
        }
        startTransition(async () => {
            const result = await run(() => requestOtp(value));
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
            const result = await run(() => verifyOtp(sentTo, code));
            if (result.ok) {
                /** Hand the guest's browser-kept "recently viewed" over to the account, then forget it. */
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
            } else setError(result.error);
        });
    };

    return (
        <div className="space-y-5">
            {sentTo === null ? (
                <form onSubmit={onPhone} className="space-y-4">
                    <Field label={t("phone")} htmlFor="otp-phone" error={error}>
                        <div className="relative">
                            <Smartphone
                                aria-hidden="true"
                                className="pointer-events-none absolute start-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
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
                                aria-describedby={error ? "otp-phone-error" : undefined}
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
                    <Field label={t("code")} htmlFor="otp-code" error={error}>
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
                            className="h-13 text-center text-xl tracking-[0.5em]"
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? "otp-code-error" : undefined}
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
                            className="font-semibold text-accent-ink hover:underline"
                        >
                            {t("changePhone")}
                        </button>
                        <button
                            type="button"
                            disabled={cooldown > 0 || pending}
                            onClick={() => send(sentTo)}
                            className="font-semibold text-accent-ink hover:underline disabled:text-muted-foreground disabled:no-underline"
                        >
                            {cooldown > 0 ? t("resendIn", { seconds: localDigits(cooldown, locale) }) : t("resend")}
                        </button>
                    </div>
                </form>
            )}
            {devInboxUrl ? (
                <Notice tone="info" live={false}>
                    <span className="inline-flex items-start gap-1.5">
                        <MessageSquareText aria-hidden="true" className="mt-1 size-4 shrink-0" />
                        <span>
                            {t("devHint")}{" "}
                            <a
                                href={devInboxUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-bold break-all text-accent-ink underline"
                                dir="ltr"
                            >
                                {devInboxUrl}
                            </a>
                        </span>
                    </span>
                </Notice>
            ) : null}
        </div>
    );
}
