"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { type CheckoutAccountResult, sendCheckoutCode, verifyCheckoutPhone } from "#/actions/checkout";
import type { ActionFailure, ActionResult } from "#/actions/result";
import { CHECKOUT_CODE_LENGTH, CHECKOUT_RESEND_SECONDS, verificationFailureTarget } from "#/lib/checkout-account";
import type { useActionRunner } from "#/lib/use-action";

type Runner = ReturnType<typeof useActionRunner>;
type CodeSent = ActionResult<{ phone: string; expiresIn: number }>;

export interface CheckoutVerificationOptions {
    run: Runner;
    /** The code checked out: the buyer is signed in now — place the order. */
    onVerified: (result: CheckoutAccountResult) => void;
    /** A refusal that belongs on the checkout form (an address field, the cart, the network). */
    onFormFailure: (failure: ActionFailure) => void;
    /** The step opened or closed (a template drives its sheet / dialog from this). */
    onOpenChange?: (open: boolean) => void;
}

/**
 * The guest's one verification step inside "place order": the number (prefilled from the
 * recipient field, editable), a texted 6-digit code, "send again" after a countdown, and clear
 * errors. Wrong / expired codes and the API's resend limits keep the step (and the whole checkout
 * form and cart) as they are; only a valid code moves on, through `onVerified`.
 */
export function useCheckoutVerification({ run, onVerified, onFormFailure, onOpenChange }: CheckoutVerificationOptions) {
    const [open, setOpenState] = useState(false);
    const [phone, setPhone] = useState("");
    const [sentTo, setSentTo] = useState<string | null>(null);
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const [session, setSession] = useState(0);
    const [sending, startSending] = useTransition();
    const [verifying, startVerifying] = useTransition();

    const openChangeRef = useRef(onOpenChange);
    useEffect(() => {
        openChangeRef.current = onOpenChange;
    }, [onOpenChange]);
    const setOpen = useCallback((next: boolean) => {
        setOpenState(next);
        openChangeRef.current?.(next);
    }, []);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    const afterSend = (result: CodeSent): boolean => {
        if (result.ok) {
            setSentTo(result.data.phone);
            setPhone(result.data.phone);
            setCode("");
            setCooldown(CHECKOUT_RESEND_SECONDS);
            return true;
        }
        if (verificationFailureTarget(result) === "form") {
            setOpen(false);
            onFormFailure(result);
            return false;
        }
        setError(result.error);
        return false;
    };

    /**
     * Open the step and text the first code. `prepare` saves the checkout draft and sends the code
     * (the API derives the new account's name and address from that draft).
     */
    const begin = (initialPhone: string, prepare: (phone: string) => Promise<CodeSent>) => {
        setPhone(initialPhone);
        setSentTo(null);
        setCode("");
        setError(null);
        setSession((s) => s + 1);
        setOpen(true);
        startSending(async () => {
            afterSend(await run(() => prepare(initialPhone)));
        });
    };

    /** Send (again) to the number in the field — after "edit number" or once the countdown ends. */
    const send = (to: string = phone) => {
        if (sending || (cooldown > 0 && sentTo !== null)) return;
        setError(null);
        startSending(async () => {
            afterSend(await run(() => sendCheckoutCode(to)));
        });
    };

    /** Back to the number field (the code just sent stays valid for that number). */
    const editPhone = () => {
        setSentTo(null);
        setCode("");
        setError(null);
    };

    const verify = (value: string = code) => {
        if (!sentTo || value.length < CHECKOUT_CODE_LENGTH || verifying) return;
        setError(null);
        startVerifying(async () => {
            const result = await run(() => verifyCheckoutPhone(sentTo, value));
            if (result.ok) {
                setOpen(false);
                onVerified(result.data);
                return;
            }
            if (verificationFailureTarget(result) === "form") {
                setOpen(false);
                onFormFailure(result);
                return;
            }
            setError(result.error);
            setCode("");
        });
    };

    const changeCode = (value: string) => {
        setCode(value);
        if (error) setError(null);
    };

    return {
        open,
        /** One per opening — key the step's form with it. */
        session,
        phone,
        setPhone,
        sentTo,
        code,
        setCode: changeCode,
        error,
        cooldown,
        sending,
        verifying,
        begin,
        send,
        editPhone,
        verify,
        close: () => setOpen(false),
    };
}

/** What {@link useCheckoutVerification} returns (`checkout.verification` in a template). */
export type CheckoutVerification = ReturnType<typeof useCheckoutVerification>;
