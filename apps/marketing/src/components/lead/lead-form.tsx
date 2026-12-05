"use client";

import { type FocusEvent, type FormEvent, startTransition, useActionState, useEffect, useRef, useState } from "react";

import { submitLead } from "#/app/[locale]/actions/lead";
import { plainButtonClasses } from "#/components/cta/button-classes";
import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import { CircleCheck } from "#/icons";
import { formatMobileForField, normalizeIranianMobile } from "#/lib/phone";

import { LEAD_FIELDS, LEAD_IDLE, type LeadRef, type LeadState } from "./lead-state";

/** Every string the form prints, read on the server (`leadStrings`) and passed in: no catalog ships. */
export interface LeadStrings {
    phone: string;
    phonePlaceholder: string;
    shop: string;
    shopPlaceholder: string;
    optional: string;
    consent: string;
    privacy: string;
    privacyHref: string;
    submit: string;
    sending: string;
    honeypot: string;
    successTitle: string;
    /** «به‌زودی با شمارهٔ <bdi>{masked}</bdi> تماس می‌گیریم.», raw: the form fills the `<bdi>`. */
    success: string;
    /** «به‌زودی با شما تماس می‌گیریم.», for a success without a masked number (no-JS redirect without `m`, an API reply without `phone_masked`). */
    successNoNumber: string;
    /** The Bale nudge, only when the owner has published a Bale handle (support content). */
    successBale?: string;
    again: string;
    /** «ثبت شمارهٔ دیگر» is a real link to `/start`, so it works before (or without) hydration. */
    againHref: string;
    invalid: string;
    unavailable: string;
}

interface LeadFormProps {
    strings: LeadStrings;
    /** The CTA the visitor came from, recorded as the lead's `source_ref`. */
    from: LeadRef;
    /** Prefix for the field ids, so the inline form and the dialog's never collide. */
    idPrefix: string;
    /** The no-JS result page shows its outcome through the same form. */
    initialState?: LeadState;
    /** Lays the two fields side by side from 768px (the final CTA's wide card). */
    wide?: boolean;
    /**
     * When the page hydrated (ms since epoch), for a form that mounts later than that: the dialog's
     * form mounts on open, and the API's 2 s bot check must measure from the page, not the click
     * (`apps/api/AGENTS.md`, caller contract). Without it the form stamps its own mount time.
     */
    startedAt?: number;
    /** What the no-JS result page puts back in the fields after a failed submit, so nothing is retyped. */
    initialValues?: LeadValues;
}

/** The submitted values `/start` carries back after an invalid or failed no-JS submit. */
export interface LeadValues {
    phone?: string;
    shop?: string;
}

/**
 * The success sentence with the masked number isolated left to right: the catalog holds it as
 * `…<bdi>{masked}</bdi>…`, and a client island has no `t.rich`, so the form splits it here. Without a
 * number it renders the catalog's own sentence (`fallback`), never the template with a hole in it.
 */
function SuccessLine({ template, fallback, masked }: { template: string; fallback: string; masked?: string }) {
    const token = "<bdi>{masked}</bdi>";
    const at = template.indexOf(token);
    if (at === -1 || !masked) return <>{fallback}</>;
    return (
        <>
            {template.slice(0, at)}
            <bdi dir="ltr">{masked}</bdi>
            {template.slice(at + token.length)}
        </>
    );
}

/** One field's label row: the label and, for the shop field, the quiet «اختیاری». */
function Label({ htmlFor, text, optional }: { htmlFor: string; text: string; optional?: string }) {
    return (
        <label htmlFor={htmlFor} className="flex items-baseline gap-2 text-mk-small text-foreground">
            {text}
            {optional ? <span className="text-mk-caption text-faint">{optional}</span> : null}
        </label>
    );
}

/** The admin's filled field (`--field` well, `--input` edge, `--input-hover` on hover), 44px, 16px text so iOS never zooms. */
const FIELD =
    "mt-2 block h-11 w-full rounded-lg border border-input bg-field px-3.5 text-base text-foreground placeholder:text-faint mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:border-input-hover motion-reduce:transition-none aria-invalid:border-danger";

function Form({
    strings,
    from,
    idPrefix,
    initialState,
    wide,
    startedAt,
    initialValues,
    onAgain,
}: LeadFormProps & { onAgain: () => void }) {
    const [state, formAction, pending] = useActionState(submitLead, initialState ?? LEAD_IDLE);
    /** When the form hydrated: the API's 2 s bot check measures from it unless `startedAt` is earlier. */
    const mountedAt = useRef(0);
    const phoneRef = useRef<HTMLInputElement>(null);
    /** Whether this form submitted in place, so the success panel takes focus only after a submit, never on load. */
    const submitted = useRef(false);
    /** The result the visitor has started correcting: editing the number clears that result's error. */
    const [editedState, setEditedState] = useState<LeadState | null>(null);
    const successRef = useRef<HTMLDivElement>(null);
    const ok = state.status === "ok";
    const showError = editedState !== state && (state.status === "invalid" || state.status === "down");

    useEffect(() => {
        mountedAt.current = Date.now();
    }, []);
    useEffect(() => {
        if (ok && submitted.current) successRef.current?.focus();
    }, [ok]);
    /**
     * After an in-place submit that came back invalid, focus returns to the number (it is
     * `aria-invalid` and described by its error). On "down" the submit button keeps focus: it is never
     * `disabled`, so a keyboard user is never dropped to `<body>` while the request runs.
     */
    useEffect(() => {
        if (submitted.current && state.status === "invalid") phoneRef.current?.focus();
    }, [state]);

    /**
     * With JavaScript the island submits itself: it adds `js=1` (answer with state, not a redirect)
     * and the hydration time, and dispatches in a transition. Preventing the native submit also keeps
     * React from resetting the form after the action, so a mistyped number stays in its field to fix.
     */
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        data.set(LEAD_FIELDS.js, "1");
        const stamp = startedAt && startedAt > 0 ? startedAt : mountedAt.current;
        if (stamp > 0) data.set(LEAD_FIELDS.startedAt, String(stamp));
        submitted.current = true;
        startTransition(() => formAction(data));
    };

    const id = (name: string) => `${idPrefix}-${name}`;
    const fieldError = showError && state.status === "invalid";
    const formError = showError && state.status === "down";

    /** Leaving the field shows a valid number the way the placeholder groups it; anything else is left as typed. */
    const tidyPhone = (event: FocusEvent<HTMLInputElement>) => {
        const local = normalizeIranianMobile(event.currentTarget.value);
        if (local) event.currentTarget.value = formatMobileForField(local);
    };

    return (
        <div className="mk-lead">
            <form action={formAction} onSubmit={submit} hidden={ok} aria-busy={pending} noValidate>
                <input type="hidden" name={LEAD_FIELDS.ref} value={from} />
                <div className="mk-lead-trap" aria-hidden="true">
                    <label htmlFor={id("website")}>{strings.honeypot}</label>
                    <input id={id("website")} name={LEAD_FIELDS.website} type="text" tabIndex={-1} autoComplete="off" />
                </div>

                <div className={wide ? "grid gap-4 md:grid-cols-2" : "grid gap-4"}>
                    <div>
                        <Label htmlFor={id("phone")} text={strings.phone} />
                        <input
                            id={id("phone")}
                            name={LEAD_FIELDS.phone}
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel-national"
                            dir="ltr"
                            required
                            maxLength={32}
                            placeholder={strings.phonePlaceholder}
                            ref={phoneRef}
                            defaultValue={initialValues?.phone}
                            aria-invalid={fieldError ? true : undefined}
                            aria-describedby={fieldError ? id("phone-error") : undefined}
                            onBlur={tidyPhone}
                            onInput={() => setEditedState(state)}
                            className={`${FIELD} text-end tabular-nums`}
                        />
                        <p id={id("phone-error")} aria-live="polite" className="mt-2 text-mk-small text-danger empty:hidden">
                            {fieldError ? strings.invalid : ""}
                        </p>
                    </div>
                    <div>
                        <Label htmlFor={id("shop")} text={strings.shop} optional={strings.optional} />
                        <input
                            id={id("shop")}
                            name={LEAD_FIELDS.shop}
                            type="text"
                            autoComplete="organization"
                            maxLength={120}
                            defaultValue={initialValues?.shop}
                            placeholder={strings.shopPlaceholder}
                            className={FIELD}
                        />
                    </div>
                </div>

                <div
                    className={
                        wide
                            ? "mt-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between"
                            : "mt-5 flex flex-col gap-4"
                    }
                >
                    <p className="text-balance text-mk-caption text-faint md:max-w-[24rem]">
                        {strings.consent}{" "}
                        <a href={strings.privacyHref} className={TEXT_LINK_CLASSES}>
                            {strings.privacy}
                        </a>
                    </p>
                    <button
                        type="submit"
                        aria-disabled={pending ? true : undefined}
                        className={`${plainButtonClasses()} aria-disabled:opacity-60 max-md:w-full ${wide ? "" : "w-full"}`}
                    >
                        {pending ? strings.sending : strings.submit}
                    </button>
                </div>
            </form>

            <div ref={successRef} tabIndex={-1} hidden={!ok} className="mk-lead-success outline-none">
                <CircleCheck aria-hidden className="mk-lead-check size-7 text-success" strokeWidth={1.75} />
                <p className="mt-3 text-mk-title text-foreground-heading">{strings.successTitle}</p>
            </div>

            <p
                id={id("status")}
                aria-live="polite"
                className={ok ? "mt-1 text-mk-body text-muted-foreground" : "mt-3 text-mk-small text-danger empty:hidden"}
            >
                {ok ? (
                    <SuccessLine template={strings.success} fallback={strings.successNoNumber} masked={state.masked} />
                ) : formError ? (
                    strings.unavailable
                ) : (
                    ""
                )}
                {ok && strings.successBale ? ` ${strings.successBale}` : null}
            </p>

            {ok ? (
                <a
                    href={strings.againHref}
                    onClick={(event) => {
                        event.preventDefault();
                        onAgain();
                    }}
                    className={`${TEXT_LINK_CLASSES} mt-4 inline-block text-mk-small`}
                >
                    {strings.again}
                </a>
            ) : null}
        </div>
    );
}

/**
 * The lead form (PLAN §3.1 «lead», P5.9): the mobile number (`dir="ltr"`, `inputMode="tel"`,
 * Persian, Arabic-Indic or Latin digits in any grouping, `+98` or not; tidied into
 * «۰۹۱۲ ۱۲۳ ۴۵۶۷» on blur), the optional shop name or Instagram handle, the consent line with the
 * privacy link, and «ثبت شماره».
 *
 * It renders in the server HTML and works with no JavaScript: the browser posts it to the server
 * action, which answers with a 303 to `/start` (post/redirect/get). Once hydrated it submits in
 * place through `useActionState` (`submit`); the result replaces the form (success, focus moved to it)
 * or lands in an `aria-live="polite"` line: a mistyped number right under its field (focus goes back
 * to the field), the API being down under the button (focus stays on it). «ثبت شمارهٔ دیگر» is a
 * link to `/start` that, once hydrated, remounts a fresh form in place instead.
 *
 * A hidden honeypot field and the hydration time feed the API's silent bot drop; a person never
 * sees either. Class strings are written out (`plainButtonClasses`, `TEXT_LINK_CLASSES`) so
 * `tailwind-merge` stays out of the island.
 */
export function LeadForm(props: LeadFormProps) {
    const [round, setRound] = useState(0);
    return (
        <Form
            key={round}
            {...props}
            idPrefix={round === 0 ? props.idPrefix : `${props.idPrefix}-${round}`}
            initialState={round === 0 ? props.initialState : undefined}
            initialValues={round === 0 ? props.initialValues : undefined}
            onAgain={() => setRound((value) => value + 1)}
        />
    );
}
