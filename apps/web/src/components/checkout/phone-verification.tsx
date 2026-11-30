"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Field, Input } from "#/components/ui/field";
import { Sheet } from "#/components/ui/sheet";
import { CHECKOUT_CODE_LENGTH } from "#/lib/checkout-account";
import type { CheckoutVerification } from "#/lib/client/use-checkout-verification";
import { localDigits } from "#/lib/format";
import { asciiDigits } from "#/lib/phone";

/** `m:ss` in the locale's digits. */
function clock(seconds: number, locale: string): string {
    const safe = Math.max(0, Math.trunc(seconds));
    return localDigits(`${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`, locale);
}

/**
 * The starter template's take on the guest's mobile verification (a simpler look than bazaar's): a
 * sheet (a dialog on wider screens) with the number, one code field with SMS autofill, a resend
 * countdown and the error in place. "Place order" opens it; a valid code signs the buyer up (or in)
 * and the order is placed. Rendered outside the checkout `<form>` (forms cannot nest).
 */
export function PhoneVerification({
    verification,
    devInboxUrl,
}: {
    verification: CheckoutVerification;
    devInboxUrl: string | null;
}) {
    const t = useTranslations("checkout.verify");
    const locale = useLocale();
    const { sentTo, error, sending, verifying, cooldown } = verification;

    useEffect(() => {
        if (sentTo) document.getElementById("checkout-verify-code")?.focus();
    }, [sentTo]);

    const onPhone = (event: FormEvent) => {
        event.preventDefault();
        verification.send(verification.phone);
    };
    const onCode = (event: FormEvent) => {
        event.preventDefault();
        verification.verify();
    };

    return (
        <Sheet open={verification.open} onClose={verification.close} desktop="dialog" title={t("title")}>
            <p className="mb-4 text-sm leading-7 text-muted-foreground">{t("description")}</p>
            {sentTo === null ? (
                <form key={`phone-${verification.session}`} onSubmit={onPhone} noValidate className="space-y-4">
                    <Field label={t("phoneLabel")} htmlFor="checkout-verify-phone" error={error ?? undefined}>
                        <Input
                            id="checkout-verify-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            enterKeyHint="send"
                            dir="ltr"
                            value={verification.phone}
                            onChange={(event) => verification.setPhone(event.target.value)}
                            aria-invalid={Boolean(error) || undefined}
                            disabled={sending}
                        />
                    </Field>
                    <Button type="submit" size="lg" className="w-full" loading={sending}>
                        {sending ? t("sending") : t("sendCode")}
                    </Button>
                </form>
            ) : (
                <form key={`code-${verification.session}`} onSubmit={onCode} noValidate className="space-y-4">
                    <p className="text-sm text-foreground">
                        {t("codeSentTo")}{" "}
                        <bdi dir="ltr" className="font-bold tabular-nums">
                            {localDigits(sentTo, locale)}
                        </bdi>{" "}
                        <button
                            type="button"
                            onClick={verification.editPhone}
                            className="font-bold text-accent-ink underline-offset-4 hover:underline"
                        >
                            {t("editPhone")}
                        </button>
                    </p>
                    <Field label={t("codeLabel")} htmlFor="checkout-verify-code" error={error ?? undefined}>
                        <Input
                            id="checkout-verify-code"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            enterKeyHint="done"
                            maxLength={CHECKOUT_CODE_LENGTH}
                            dir="ltr"
                            className="text-center text-lg tracking-[0.5em] tabular-nums"
                            value={verification.code}
                            onChange={(event) => {
                                const value = asciiDigits(event.target.value).slice(0, CHECKOUT_CODE_LENGTH);
                                verification.setCode(value);
                                if (value.length === CHECKOUT_CODE_LENGTH) verification.verify(value);
                            }}
                            aria-invalid={Boolean(error) || undefined}
                            disabled={verifying}
                        />
                    </Field>
                    <p className="text-sm text-muted-foreground">
                        {cooldown > 0 ? (
                            t("resendIn", { time: clock(cooldown, locale) })
                        ) : (
                            <button
                                type="button"
                                disabled={sending}
                                onClick={() => verification.send(sentTo)}
                                className="font-bold text-accent-ink underline-offset-4 hover:underline disabled:opacity-60"
                            >
                                {sending ? t("sending") : t("resend")}
                            </button>
                        )}
                    </p>
                    <Button
                        type="submit"
                        size="lg"
                        className="w-full"
                        loading={verifying}
                        disabled={verification.code.length < CHECKOUT_CODE_LENGTH}
                    >
                        {verifying ? t("confirming") : t("confirm")}
                    </Button>
                </form>
            )}
            {devInboxUrl ? (
                <p className="mt-4 text-xs break-all text-muted-foreground" dir="ltr">
                    <a href={devInboxUrl} target="_blank" rel="noreferrer" className="underline">
                        {devInboxUrl}
                    </a>
                </p>
            ) : null}
        </Sheet>
    );
}
