import type { FocusEvent } from "react";

import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import { formatMobileForField, normalizeIranianMobile } from "#/lib/phone";
import { type SignupRef, type SignupView, type Utm, errorField } from "#/lib/signup/flow";

import { FIELD, FieldError, HINT, LABEL, Submit, errorText } from "./parts";
import type { StepProps } from "./signup-types";

interface PhoneStepProps extends StepProps {
    view: Extract<SignupView, { step: "phone" }>;
    from: SignupRef | null;
    utm: Utm | null;
    /** Where someone who already has a shop signs in: the admin host. */
    signInHref: string;
}

/** The first screen: the number. Going on accepts the terms, said in a sentence under the button. */
export function PhoneStep({ strings, action, onSubmit, busy, error, onEdit, view, from, utm, signInHref }: PhoneStepProps) {
    const refused = error && errorField(error.code) === "phone" ? error : undefined;
    const given = normalizeIranianMobile(view.phone ?? "");
    /** Leaving the field shows a valid number grouped like the placeholder; anything else stays as typed. */
    const tidy = (event: FocusEvent<HTMLInputElement>) => {
        const local = normalizeIranianMobile(event.currentTarget.value);
        if (local) event.currentTarget.value = formatMobileForField(local);
    };
    const legal = (href: string, label: string) => (
        <a href={href} target="_blank" rel="noopener" className={TEXT_LINK_CLASSES}>
            {label}
            <span className="sr-only"> {strings.phone.newTab}</span>
        </a>
    );
    return (
        <>
            <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
                {from ? <input type="hidden" name="ref" value={from} /> : null}
                {Object.entries(utm ?? {}).map(([key, value]) => (
                    <input key={key} type="hidden" name={`utm_${key}`} value={value} />
                ))}
                <div className="mk-lead-trap" aria-hidden="true">
                    <label htmlFor="signup-website">{strings.phone.honeypot}</label>
                    <input id="signup-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
                </div>

                <label htmlFor="signup-phone" className={LABEL}>
                    {strings.phone.label}
                </label>
                <input
                    id="signup-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    dir="ltr"
                    required
                    maxLength={32}
                    placeholder={strings.phone.placeholder}
                    defaultValue={given ? formatMobileForField(given) : view.phone}
                    aria-invalid={refused ? true : undefined}
                    aria-describedby={refused ? "signup-phone-error signup-phone-hint" : "signup-phone-hint"}
                    onBlur={tidy}
                    onInput={error ? onEdit : undefined}
                    className={`${FIELD} text-end tabular-nums`}
                />
                <FieldError id="signup-phone-error" text={refused ? errorText(strings, refused) : ""} />
                <p id="signup-phone-hint" className={HINT}>
                    {strings.phone.hint}
                </p>

                <div className="mt-6">
                    <Submit intent="phone" busy={busy} label={strings.phone.submit} busyLabel={strings.phone.sending} />
                </div>
                <p className="mt-3 text-mk-caption text-muted-foreground">
                    {strings.phone.termsBefore} {legal(strings.termsHref, strings.phone.termsLink)} {strings.phone.termsJoin}{" "}
                    {legal(strings.privacyHref, strings.phone.privacyLink)} {strings.phone.termsAfter}
                </p>
            </form>
            <p className="su-foot">
                {strings.phone.haveShop}{" "}
                <a href={signInHref} className={`${TEXT_LINK_CLASSES} -my-3 inline-flex min-h-11 items-center`}>
                    {strings.phone.signIn}
                </a>
            </p>
        </>
    );
}
