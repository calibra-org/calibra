import { toPersianDigits } from "@raayti/shared/digits";
import type { ReactNode, RefObject } from "react";

import { plainButtonClasses } from "#/components/cta/button-classes";
import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import { type SignupError, formatWait } from "#/lib/signup/flow";

import type { SignupStrings } from "./signup-types";

/** The admin's filled field at 48px, 16px text so iOS never zooms. */
export const FIELD =
    "mt-2 block h-12 w-full rounded-lg border border-input bg-field px-4 text-base text-foreground placeholder:text-faint mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:border-input-hover motion-reduce:transition-none aria-invalid:border-danger";
export const LABEL = "block text-mk-small text-foreground";
export const HINT = "mt-2 text-mk-caption text-faint";
/** A quiet action that submits (resend, edit, change): a text link's look on a 44px-tall button. */
export const LINK_BUTTON = `${TEXT_LINK_CLASSES} inline-flex min-h-11 items-center text-mk-small su-link`;

/** A refusal as its sentence: `{wait}` as «۱۵ دقیقهٔ دیگر», `{limit}` in Persian digits. */
export function errorText(strings: SignupStrings, error: SignupError): string {
    return strings.errors[error.code]
        .replace("{wait}", formatWait(error.wait, strings.wait))
        .replace("{limit}", toPersianDigits(error.limit ?? 2));
}

/** A raw template with one `<bdi>{arg}</bdi>` hole, filled with a left-to-right node (a client island has no `t.rich`). */
export function fillBdi(template: string, arg: string, value: ReactNode): ReactNode {
    const token = `<bdi>{${arg}}</bdi>`;
    const at = template.indexOf(token);
    if (at === -1) return template;
    return (
        <>
            {template.slice(0, at)}
            <bdi dir="ltr">{value}</bdi>
            {template.slice(at + token.length)}
        </>
    );
}

/** A screen's one question and the line under it. `signup-lede` also describes the field the screen asks for. */
export function StepHeader({
    title,
    lede,
    headingRef,
}: {
    title: string;
    lede: ReactNode;
    headingRef: RefObject<HTMLHeadingElement | null>;
}) {
    return (
        <div className="su-head">
            <h1 ref={headingRef} tabIndex={-1} className="font-display text-mk-display-3 text-foreground-heading outline-none">
                {title}
            </h1>
            <p id="signup-lede" className="mt-2 text-mk-body text-muted-foreground">
                {lede}
            </p>
        </div>
    );
}

/** The screen's button, as wide as its field; `aria-disabled`, never `disabled`, while a submit is in flight, so focus stays. */
export function Submit({
    intent,
    busy,
    label,
    busyLabel,
    variant = "primary",
}: {
    intent: string;
    busy: string | null;
    label: string;
    busyLabel?: string;
    variant?: "primary" | "secondary";
}) {
    return (
        <button
            type="submit"
            name="intent"
            value={intent}
            aria-disabled={busy ? true : undefined}
            className={`${plainButtonClasses({ variant, size: "xl" })} w-full aria-disabled:opacity-60`}
        >
            {busy === intent && busyLabel ? busyLabel : label}
        </button>
    );
}

export function FieldError({ id, text }: { id: string; text: string }) {
    return (
        <p id={id} aria-live="polite" className="mt-2 text-mk-small text-danger empty:hidden">
            {text}
        </p>
    );
}
