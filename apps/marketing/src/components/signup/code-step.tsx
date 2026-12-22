"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { CODE_LENGTH, type SignupView, errorField, normaliseCode } from "#/lib/signup/flow";

import { FIELD, FieldError, LINK_BUTTON, Submit, errorText } from "./parts";
import type { StepProps } from "./signup-types";
import { useTextedCode } from "./use-texted-code";

const RESEND_SECONDS = 60;
const CODE_SECONDS = 120;

/**
 * Seconds since the code was sent (both times are the server's, so a wrong device clock does not matter), ticking once a second while it matters (the 2-minute life of a
 * code), or `null` before hydration: the server renders the plain controls, which work without
 * JavaScript, and the countdown appears once the island runs.
 */
function useSince(sentAt: number, now: number): number | null {
    const [since, setSince] = useState<number | null>(null);
    useEffect(() => {
        const sent = Date.now() - Math.max(0, now - sentAt);
        const tick = () => setSince(Math.max(0, Math.floor((Date.now() - sent) / 1000)));
        tick();
        const timer = window.setInterval(() => {
            tick();
            if (Date.now() - sent > CODE_SECONDS * 1000) window.clearInterval(timer);
        }, 1000);
        return () => window.clearInterval(timer);
    }, [sentAt, now]);
    return since;
}

/**
 * The digits after an input event. When the boxes were already full, what was typed or pasted after
 * them starts a new code, so a wrong one is corrected by just typing the right one.
 */
export function nextDigits(before: string, raw: string): string {
    const typed = normaliseCode(raw);
    const fresh = before.length === CODE_LENGTH && typed.length > CODE_LENGTH && typed.startsWith(before);
    return (fresh ? typed.slice(CODE_LENGTH) : typed).slice(0, CODE_LENGTH);
}

/**
 * The code. One real input (so the keyboard, autofill, paste and a screen reader all meet an ordinary
 * field) lies transparent over five drawn boxes; without JavaScript the input itself is drawn. The
 * fifth digit submits, once per code: a refused code waits for a different one, never retries itself.
 */
export function CodeStep({
    strings,
    action,
    onSubmit,
    busy,
    error,
    onEdit,
    view,
    now,
}: StepProps & { view: Extract<SignupView, { step: "code" }>; now: number }) {
    const refused = error && errorField(error.code) === "code" ? error : undefined;
    const since = useSince(view.sentAt, now);
    const wait = since === null ? 0 : Math.max(0, RESEND_SECONDS - since);
    const expired = since !== null && since >= CODE_SECONDS;
    /** The first `sentAt` this step saw: a later one means a resend went out. */
    const [firstSent] = useState(view.sentAt);
    const resent = view.sentAt !== firstSent;
    let live = "";
    if (since !== null && wait === 0) live = strings.code.resendReady;
    else if (resent) live = strings.code.sent;

    const [digits, setDigits] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const submit = useRef<HTMLDivElement>(null);
    const tried = useRef("");
    const drawn = since !== null;

    const take = (next: string) => {
        setDigits(next);
        if (error) onEdit();
    };
    useTextedCode(view.sentAt, (code) => take(normaliseCode(code).slice(0, CODE_LENGTH)));

    /** Digits typed or filled in before the island ran. */
    useLayoutEffect(() => {
        if (input.current?.value) setDigits(normaliseCode(input.current.value).slice(0, CODE_LENGTH));
    }, []);

    /** A new code may repeat the old digits, so a resend forgets what was typed and tried. */
    const cleared = useRef(view.sentAt);
    useEffect(() => {
        if (cleared.current === view.sentAt) return;
        cleared.current = view.sentAt;
        tried.current = "";
        setDigits("");
    }, [view.sentAt]);

    useEffect(() => {
        if (digits.length !== CODE_LENGTH || busy || tried.current === digits) return;
        tried.current = digits;
        input.current?.form?.requestSubmit(submit.current?.querySelector("button"));
    }, [digits, busy]);

    /** The caret stays after the last digit: the boxes have no place to draw it anywhere else. */
    const caretToEnd = () => {
        const field = input.current;
        if (drawn && field && field.selectionStart === field.selectionEnd) {
            field.setSelectionRange(field.value.length, field.value.length);
        }
    };

    return (
        <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
            <label htmlFor="signup-code" className="sr-only">
                {strings.code.label}
            </label>
            <div className="su-code" dir="ltr" data-drawn={drawn ? "" : undefined} data-refused={refused ? "" : undefined}>
                <input
                    ref={input}
                    id="signup-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={toPersianDigits(digits)}
                    aria-invalid={refused ? true : undefined}
                    aria-describedby={refused ? "signup-code-error signup-lede" : "signup-lede"}
                    onChange={(event) => take(nextDigits(digits, event.currentTarget.value))}
                    onSelect={caretToEnd}
                    className={`${FIELD} text-center text-mk-title tabular-nums`}
                />
                {drawn ? (
                    <span className="su-cells" aria-hidden="true">
                        {Array.from({ length: CODE_LENGTH }, (_, index) => (
                            <span key={index} data-next={index === Math.min(digits.length, CODE_LENGTH - 1) ? "" : undefined}>
                                {toPersianDigits(digits[index] ?? "")}
                            </span>
                        ))}
                    </span>
                ) : null}
            </div>
            <FieldError id="signup-code-error" text={refused ? errorText(strings, refused) : ""} />
            {expired && !refused ? <p className="mt-2 text-mk-small text-muted-foreground">{strings.code.expired}</p> : null}

            <div ref={submit} className="mt-6">
                <Submit intent="verify" busy={busy} label={strings.code.submit} busyLabel={strings.code.sending} />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6">
                <button
                    type="submit"
                    name="intent"
                    value="resend"
                    aria-disabled={wait > 0 || busy ? true : undefined}
                    onClick={(event) => {
                        if (wait > 0) event.preventDefault();
                    }}
                    className={LINK_BUTTON}
                >
                    {wait > 0 ? (
                        <span className="font-normal tabular-nums">
                            {strings.code.resendIn.replace("{n}", toPersianDigits(wait))}
                        </span>
                    ) : (
                        strings.code.resend
                    )}
                </button>
                <button type="submit" name="intent" value="edit" className={LINK_BUTTON}>
                    {strings.code.edit}
                </button>
            </div>
            <p aria-live="polite" className="sr-only">
                {live}
            </p>
        </form>
    );
}
