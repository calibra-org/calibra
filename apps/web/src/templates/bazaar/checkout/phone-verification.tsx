"use client";

import { MessageSquareText, PencilLine, ShieldCheck, Smartphone } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef } from "react";

import { CHECKOUT_CODE_LENGTH } from "#/lib/checkout-account";
import type { CheckoutVerification } from "#/lib/client/use-checkout-verification";
import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { OtpCodeField } from "../auth/otp-code-field";
import { resendClock } from "../auth/otp-login";
import { Button } from "../ui/button";
import { Input } from "../ui/field";
import { Notice } from "../ui/notice";
import type { OverlayRootProps } from "../ui/overlay";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

/**
 * The guest's one verification step, opened by "place order" when the shop creates accounts for
 * guest buyers: a bottom sheet on phones, a centred dialog from `md`. The number comes prefilled
 * from the recipient field (editable), the code is sent as the sheet opens, the six slots take
 * paste and SMS autofill, a full code confirms on its own, and "send again" counts down. Every
 * refusal stays in the sheet; the checkout form behind it never changes. A valid code signs the
 * buyer up (or in) and the order is placed straight away.
 */
export function PhoneVerificationSheet({
    overlay,
    verification,
    devInboxUrl,
}: {
    overlay: OverlayRootProps & { session: number };
    verification: CheckoutVerification;
    devInboxUrl: string | null;
}) {
    const t = useTranslations("checkout.verify");
    return (
        <Sheet
            open={overlay.open}
            onOpenChange={(next) => {
                overlay.onOpenChange(next);
                if (!next) verification.close();
            }}
            onOpenChangeComplete={overlay.onOpenChangeComplete}
            title={t("title")}
        >
            <VerificationForm key={overlay.session} verification={verification} devInboxUrl={devInboxUrl} />
        </Sheet>
    );
}

function VerificationForm({ verification, devInboxUrl }: { verification: CheckoutVerification; devInboxUrl: string | null }) {
    const t = useTranslations("checkout.verify");
    const locale = useLocale();
    const firstSlot = useRef<HTMLInputElement>(null);
    const phoneField = useRef<HTMLInputElement>(null);
    const { sentTo, error, sending, verifying, cooldown } = verification;

    useEffect(() => {
        if (sentTo) firstSlot.current?.focus();
        else if (!sending) phoneField.current?.focus();
    }, [sentTo, sending]);

    const onPhone = (event: FormEvent) => {
        event.preventDefault();
        verification.send(verification.phone);
    };
    const onCode = (event: FormEvent) => {
        event.preventDefault();
        verification.verify();
    };

    const intro = (
        <div className="mb-4 flex gap-3 rounded-tile bg-accent-soft/40 p-3">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-ink" />
            <p className="text-body-sm text-foreground">{t("description")}</p>
        </div>
    );
    const inbox = devInboxUrl ? (
        <Notice tone="info" live={false} icon={MessageSquareText} className="mt-4">
            <a
                href={devInboxUrl}
                target="_blank"
                rel="noreferrer"
                className="font-bold break-all text-accent-ink underline"
                dir="ltr"
            >
                {devInboxUrl}
            </a>
        </Notice>
    ) : null;

    if (sentTo === null) {
        return (
            <form onSubmit={onPhone} noValidate data-testid="verify-phone-form">
                {intro}
                <label htmlFor="checkout-verify-phone" className="mb-1.5 block text-body-sm font-bold text-foreground">
                    {t("phoneLabel")}
                </label>
                <div className="relative">
                    <Smartphone
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        ref={phoneField}
                        id="checkout-verify-phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        enterKeyHint="send"
                        dir="ltr"
                        required
                        value={verification.phone}
                        onChange={(event) => verification.setPhone(event.target.value)}
                        className="h-12 ps-11 text-start tracking-wide tabular-nums"
                        invalid={Boolean(error)}
                        aria-describedby={error ? "checkout-verify-error" : undefined}
                        disabled={sending}
                    />
                </div>
                {error ? (
                    <p id="checkout-verify-error" role="alert" className="mt-1.5 text-body-sm text-danger-ink">
                        {error}
                    </p>
                ) : null}
                <Button type="submit" size="lg" block loading={sending} className="mt-4">
                    {sending ? t("sending") : t("sendCode")}
                </Button>
                {inbox}
            </form>
        );
    }

    const describedBy = error ? "checkout-verify-error checkout-verify-hint" : "checkout-verify-hint";
    return (
        <form onSubmit={onCode} noValidate data-testid="verify-code-form">
            {intro}
            <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
                <span>
                    {t("codeSentTo")}{" "}
                    <bdi dir="ltr" className="font-bold text-foreground tabular-nums">
                        {localDigits(sentTo, locale)}
                    </bdi>
                </span>
                <button
                    type="button"
                    onClick={verification.editPhone}
                    disabled={verifying}
                    className={cn(
                        "inline-flex items-center gap-1 rounded-control px-1 font-bold text-accent-ink hover:underline disabled:opacity-60",
                        FOCUS_RING,
                    )}
                >
                    <PencilLine aria-hidden="true" className="size-4" />
                    {t("editPhone")}
                </button>
            </div>
            <label htmlFor="checkout-verify-code" className="mb-2 block text-body-sm font-bold text-foreground">
                {t("codeLabel")}
            </label>
            <OtpCodeField
                id="checkout-verify-code"
                inputRef={firstSlot}
                value={verification.code}
                onValueChange={verification.setCode}
                onComplete={(value) => {
                    verification.setCode(value);
                    verification.verify(value);
                }}
                disabled={verifying}
                invalid={Boolean(error)}
                describedBy={describedBy}
                listening={!verifying}
            />
            {error ? (
                <p id="checkout-verify-error" role="alert" className="mt-2 text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            <p id="checkout-verify-hint" className="mt-2 text-body-sm text-muted-foreground">
                {cooldown > 0 ? (
                    <span aria-live="off">{t("resendIn", { time: resendClock(cooldown, locale) })}</span>
                ) : (
                    <button
                        type="button"
                        disabled={sending || verifying}
                        onClick={() => verification.send(sentTo)}
                        className={cn(
                            "rounded-control px-0.5 font-bold text-accent-ink hover:underline disabled:opacity-60",
                            FOCUS_RING,
                        )}
                    >
                        {sending ? t("sending") : t("resend")}
                    </button>
                )}
            </p>
            <Button
                type="submit"
                size="lg"
                block
                loading={verifying}
                disabled={verification.code.length < CHECKOUT_CODE_LENGTH}
                className="mt-4"
            >
                {verifying ? t("confirming") : t("confirm")}
            </Button>
            {inbox}
        </form>
    );
}
