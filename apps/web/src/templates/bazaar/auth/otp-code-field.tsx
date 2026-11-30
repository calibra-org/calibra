"use client";

import { OTPField } from "@base-ui/react/otp-field";
import { useTranslations } from "next-intl";
import { type Ref, useEffect, useRef } from "react";

import { asciiDigits } from "#/lib/phone";
import { cn } from "#/templates/bazaar/lib/cn";

/** Digits in the API's one-time code. */
export const OTP_LENGTH = 6;

/**
 * The six-digit one-time code in separate slots (Base UI OTP Field: paste, arrow keys, the first
 * slot carries `autocomplete="one-time-code"` so iOS offers the texted code above the keyboard).
 * While `listening`, Chrome on Android's WebOTP reads the code from the incoming SMS (only for a
 * message whose last line binds it to this origin, `@shop.example #123456`) and completes the field
 * without typing. Shared by the sign-in page and the checkout's phone verification.
 */
export function OtpCodeField({
    id,
    value,
    onValueChange,
    onComplete,
    disabled,
    invalid,
    describedBy,
    listening,
    inputRef,
}: {
    id: string;
    value: string;
    onValueChange: (value: string) => void;
    /** All six digits are in (typed, pasted or read from the SMS). */
    onComplete: (value: string) => void;
    disabled?: boolean;
    invalid?: boolean;
    describedBy?: string;
    /** A code is on its way: ask the browser to read it from the SMS (aborted when this turns off). */
    listening: boolean;
    inputRef?: Ref<HTMLInputElement>;
}) {
    const tb = useTranslations("bazaar.auth");
    const completeRef = useRef(onComplete);
    useEffect(() => {
        completeRef.current = onComplete;
    }, [onComplete]);

    useEffect(() => {
        if (!listening || typeof window === "undefined" || !("OTPCredential" in window)) return;
        const controller = new AbortController();
        const request = { otp: { transport: ["sms"] }, signal: controller.signal } as CredentialRequestOptions;
        navigator.credentials
            .get(request)
            .then((credential) => {
                const code = asciiDigits((credential as { code?: string } | null)?.code ?? "");
                if (code.length === OTP_LENGTH) completeRef.current(code);
            })
            .catch(() => undefined);
        return () => controller.abort();
    }, [listening]);

    return (
        <OTPField.Root
            id={id}
            length={OTP_LENGTH}
            value={value}
            onValueChange={onValueChange}
            validationType="none"
            inputMode="numeric"
            normalizeValue={asciiDigits}
            onValueComplete={onComplete}
            disabled={disabled}
            aria-describedby={describedBy}
            dir="ltr"
            className="grid grid-cols-6 gap-2"
        >
            {Array.from({ length: OTP_LENGTH }, (_, index) => (
                <OTPField.Input
                    key={index}
                    ref={index === 0 ? inputRef : undefined}
                    aria-label={index === 0 ? undefined : tb("digitOf", { index: index + 1, total: OTP_LENGTH })}
                    className={cn(
                        "h-13 w-full rounded-control border-2 bg-field text-center text-title font-bold text-foreground tabular-nums transition-colors outline-none",
                        "focus:border-accent-ink focus:ring-2 focus:ring-ring",
                        invalid ? "border-danger" : "border-border-strong data-filled:border-foreground/40",
                        "disabled:opacity-60",
                    )}
                />
            ))}
        </OTPField.Root>
    );
}
