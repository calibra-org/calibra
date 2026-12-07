"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import {
    type FocusEvent,
    type FormEvent,
    type ReactNode,
    type RefObject,
    startTransition,
    useActionState,
    useEffect,
    useRef,
    useState,
} from "react";

import { checkSlug, signupAction } from "#/app/[locale]/signup/actions";
import { plainButtonClasses } from "#/components/cta/button-classes";
import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import { formatMobileForField, normalizeIranianMobile } from "#/lib/phone";
import {
    type ShopLink,
    type SignupError,
    type SignupErrorCode,
    type SignupRef,
    type SignupState,
    type SignupView,
    type SlugReason,
    type SlugVerdict,
    type Utm,
    type WaitStrings,
    adminLoginUrl,
    errorField,
    formatWait,
    normaliseSlugInput,
} from "#/lib/signup/flow";

import { ShopNameContext } from "./shop-name-slot";

/** Every string the flow prints, read on the server (`signupStrings`) and passed in: no catalog ships. */
export interface SignupStrings {
    /** «مرحلهٔ {n} از ۳». */
    stepOf: string;
    phone: {
        title: string;
        lede: string;
        label: string;
        placeholder: string;
        hint: string;
        termsLink: string;
        termsJoin: string;
        privacyLink: string;
        termsAfter: string;
        newTab: string;
        honeypot: string;
        submit: string;
        sending: string;
    };
    code: {
        title: string;
        /** «… به شمارهٔ <bdi>{masked}</bdi> پیامک شد.», raw. */
        lede: string;
        label: string;
        edit: string;
        submit: string;
        sending: string;
        resend: string;
        /** «ارسال دوباره تا {n} ثانیهٔ دیگر», raw. */
        resendIn: string;
        resendReady: string;
        expiry: string;
        expired: string;
        sent: string;
    };
    existing: { title: string; lede: string; enter: string; account: string; create: string };
    shop: {
        title: string;
        lede: string;
        nameLabel: string;
        namePlaceholder: string;
        slugLabel: string;
        slugPlaceholder: string;
        slugHint: string;
        /** «فروشگاهتان در <bdi>{host}</bdi>», raw. */
        preview: string;
        checking: string;
        available: string;
        suggestions: string;
        useSuggestion: string;
        submit: string;
        sending: string;
        reasons: Record<SlugReason, string>;
    };
    building: { title: string; lede: string; cropLabel: string; manual: string };
    ready: { title: string; lede: string; login: string };
    paused: { title: string; lede: string; cta: string };
    restart: string;
    contact: string;
    wait: WaitStrings;
    errors: Record<SignupErrorCode, string>;
    termsHref: string;
    privacyHref: string;
    /** The lead form (`/start`): where a paused signup or an SMS outage sends the visitor. */
    leadHref: string;
}

interface SignupFlowProps {
    strings: SignupStrings;
    initial: SignupState;
    /** The CTA the visitor came from (`?ref=`), stored with the flow and sent with E5. */
    from: SignupRef | null;
    utm: Utm | null;
    /** The shops' host suffix, for the address preview (`<slug>.raayti.com`). */
    shopHost: string;
    /** The one admin origin (`dashboard.raayti.com` over https): the existing-shops step's account sign-in. */
    adminOrigin: string;
    /** The building screen's picture (`BuildingShot`), rendered on the server. */
    building: ReactNode;
}

/** The admin's filled field, 44px, 16px text so iOS never zooms (the lead form's). */
const FIELD =
    "mt-2 block h-11 w-full rounded-lg border border-input bg-field px-3.5 text-base text-foreground placeholder:text-faint mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:border-input-hover motion-reduce:transition-none aria-invalid:border-danger";
const LABEL = "block text-mk-small text-foreground";
const FIELD_ERROR = "mt-2 text-mk-small text-danger empty:hidden";
const HINT = "mt-2 text-mk-caption text-faint";
/** A quiet action that submits (resend, edit, restart): a text link's look on a 44px-tall button. */
const LINK_BUTTON = `${TEXT_LINK_CLASSES} inline-flex min-h-11 items-center text-mk-small aria-disabled:cursor-default aria-disabled:text-faint aria-disabled:no-underline`;

/** A refusal as its sentence: `{wait}` as «۱۵ دقیقهٔ دیگر», `{limit}` in Persian digits. */
function errorText(strings: SignupStrings, error: SignupError): string {
    return strings.errors[error.code]
        .replace("{wait}", formatWait(error.wait, strings.wait))
        .replace("{limit}", toPersianDigits(error.limit ?? 2));
}

/** A raw template with one `<bdi>{arg}</bdi>` hole, filled with a left-to-right node (a client island has no `t.rich`). */
function fillBdi(template: string, arg: string, value: ReactNode): ReactNode {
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

/** The step's number for «مرحلهٔ … از ۳», or `null` on the result screens. */
function stepNumber(view: SignupView): number | null {
    if (view.step === "phone") return 1;
    if (view.step === "code") return 2;
    if (view.step === "existing" || view.step === "shop") return 3;
    return null;
}

function Header({
    strings,
    view,
    title,
    lede,
    headingRef,
    centred,
}: {
    strings: SignupStrings;
    view: SignupView;
    title: string;
    lede: ReactNode;
    headingRef: RefObject<HTMLHeadingElement | null>;
    centred?: boolean;
}) {
    const n = stepNumber(view);
    return (
        <div className={centred ? "mx-auto max-w-[40rem] text-center" : "max-w-[40rem]"}>
            {n ? <p className="text-mk-label text-faint">{strings.stepOf.replace("{n}", toPersianDigits(n))}</p> : null}
            <h1
                ref={headingRef}
                tabIndex={-1}
                className={`${n ? "mt-3 " : ""}font-display text-mk-display-2 text-foreground-heading outline-none`}
            >
                {title}
            </h1>
            <p className="mt-5 text-mk-lede text-muted-foreground">{lede}</p>
        </div>
    );
}

interface StepProps {
    strings: SignupStrings;
    action: (data: FormData) => void;
    onSubmit: (event: FormEvent<HTMLFormElement>) => void;
    /** The intent in flight, if any: its button reads «در حال …» and every submit is held. */
    busy: string | null;
    /** The refusal on screen (cleared once the visitor edits the field it names). */
    error: SignupError | undefined;
    onEdit: () => void;
}

/** A submit button carrying its `intent`; `aria-disabled`, never `disabled`, while a submit is in flight, so focus stays. */
function Submit({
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
            className={`${plainButtonClasses({ variant })} w-full aria-disabled:opacity-60 md:w-auto`}
        >
            {busy === intent && busyLabel ? busyLabel : label}
        </button>
    );
}

function FieldError({ id, text }: { id: string; text: string }) {
    return (
        <p id={id} aria-live="polite" className={FIELD_ERROR}>
            {text}
        </p>
    );
}

/** Step 1: the number, the terms and «دریافت کد». */
function PhoneStep({
    strings,
    action,
    onSubmit,
    busy,
    error,
    onEdit,
    view,
    from,
    utm,
}: StepProps & { view: Extract<SignupView, { step: "phone" }>; from: SignupRef | null; utm: Utm | null }) {
    const field = error ? errorField(error.code) : null;
    /** Leaving the field shows a valid number grouped like the placeholder; anything else stays as typed. */
    const tidy = (event: FocusEvent<HTMLInputElement>) => {
        const local = normalizeIranianMobile(event.currentTarget.value);
        if (local) event.currentTarget.value = formatMobileForField(local);
    };
    return (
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
                defaultValue={view.phone}
                aria-invalid={field === "phone" ? true : undefined}
                aria-describedby={field === "phone" ? "signup-phone-error signup-phone-hint" : "signup-phone-hint"}
                onBlur={tidy}
                onInput={field === "phone" ? onEdit : undefined}
                className={`${FIELD} text-end tabular-nums`}
            />
            <p id="signup-phone-hint" className={HINT}>
                {strings.phone.hint}
            </p>
            <FieldError id="signup-phone-error" text={field === "phone" && error ? errorText(strings, error) : ""} />

            <div className="mt-5 flex min-h-11 items-start gap-3">
                <input
                    id="signup-terms"
                    name="terms"
                    type="checkbox"
                    value="1"
                    required
                    aria-invalid={field === "terms" ? true : undefined}
                    aria-describedby={field === "terms" ? "signup-terms-error" : undefined}
                    onChange={field === "terms" ? onEdit : undefined}
                    className="size-6 shrink-0 accent-foreground mk-focus-ring"
                />
                <label htmlFor="signup-terms" className="text-mk-small text-muted-foreground">
                    <a href={strings.termsHref} target="_blank" rel="noopener" className={TEXT_LINK_CLASSES}>
                        {strings.phone.termsLink}
                        <span className="sr-only"> {strings.phone.newTab}</span>
                    </a>{" "}
                    {strings.phone.termsJoin}{" "}
                    <a href={strings.privacyHref} target="_blank" rel="noopener" className={TEXT_LINK_CLASSES}>
                        {strings.phone.privacyLink}
                        <span className="sr-only"> {strings.phone.newTab}</span>
                    </a>{" "}
                    {strings.phone.termsAfter}
                </label>
            </div>
            <FieldError id="signup-terms-error" text={field === "terms" && error ? errorText(strings, error) : ""} />

            <div className="mt-6">
                <Submit intent="phone" busy={busy} label={strings.phone.submit} busyLabel={strings.phone.sending} />
            </div>
        </form>
    );
}

const RESEND_SECONDS = 60;
const CODE_SECONDS = 120;

/**
 * Seconds since the code was sent, ticking once a second while it matters (the 2-minute life of a
 * code), or `null` before hydration: the server renders the plain controls, which work without
 * JavaScript, and the countdown appears once the island runs.
 */
function useSince(sentAt: number): number | null {
    const [since, setSince] = useState<number | null>(null);
    useEffect(() => {
        const tick = () => setSince(Math.max(0, Math.floor((Date.now() - sentAt) / 1000)));
        tick();
        const timer = window.setInterval(() => {
            tick();
            if (Date.now() - sentAt > CODE_SECONDS * 1000) window.clearInterval(timer);
        }, 1000);
        return () => window.clearInterval(timer);
    }, [sentAt]);
    return since;
}

/** Step 2: the code, «ویرایش شماره», and «ارسال دوبارهٔ کد» after 60 s (announced only at zero). */
function CodeStep({
    strings,
    action,
    onSubmit,
    busy,
    error,
    onEdit,
    view,
}: StepProps & { view: Extract<SignupView, { step: "code" }> }) {
    const field = error ? errorField(error.code) : null;
    const since = useSince(view.sentAt);
    const wait = since === null ? 0 : Math.max(0, RESEND_SECONDS - since);
    const expired = since !== null && since >= CODE_SECONDS;
    /** The first `sentAt` this step saw: a later one means a resend went out. */
    const [firstSent] = useState(view.sentAt);
    const resent = view.sentAt !== firstSent;
    let live = "";
    if (since !== null && wait === 0) live = strings.code.resendReady;
    else if (resent) live = strings.code.sent;

    return (
        <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
            <label htmlFor="signup-code" className={LABEL}>
                {strings.code.label}
            </label>
            <input
                id="signup-code"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={8}
                required
                aria-invalid={field === "code" ? true : undefined}
                aria-describedby={field === "code" ? "signup-code-error signup-code-hint" : "signup-code-hint"}
                onInput={field === "code" ? onEdit : undefined}
                className={`${FIELD} max-w-[12rem] text-center text-mk-title tabular-nums`}
            />
            <p id="signup-code-hint" className={HINT}>
                {expired ? strings.code.expired : strings.code.expiry}
            </p>
            <FieldError id="signup-code-error" text={field === "code" && error ? errorText(strings, error) : ""} />

            <div className="mt-6">
                <Submit intent="verify" busy={busy} label={strings.code.submit} busyLabel={strings.code.sending} />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1">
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
                    {strings.code.resend}
                    {wait > 0 ? (
                        <span aria-hidden className="ms-2 font-normal text-faint tabular-nums">
                            ({strings.code.resendIn.replace("{n}", toPersianDigits(wait))})
                        </span>
                    ) : null}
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

/**
 * After the code: the phone already owns shops. One sign-in to the account on the admin host (its
 * shop list), a direct link to each shop's admin page, or start another (unless the cap is reached).
 */
function ExistingStep({
    strings,
    action,
    onSubmit,
    busy,
    view,
    shopHost,
    adminOrigin,
}: StepProps & { view: Extract<SignupView, { step: "existing" }>; shopHost: string; adminOrigin: string }) {
    return (
        <div>
            <a href={`${adminOrigin}/`} className={`${plainButtonClasses()} mb-4 w-full md:w-auto`}>
                {strings.existing.account}
            </a>
            <ul className="flex flex-col gap-3">
                {view.shops.map((shop: ShopLink) => (
                    <li key={shop.slug} className="flex flex-col gap-1">
                        <a
                            href={adminLoginUrl(adminOrigin, shop.slug)}
                            className={`${plainButtonClasses({ variant: "secondary" })} w-full justify-between md:w-auto md:justify-center`}
                        >
                            {strings.existing.enter.replace("{name}", shop.name)}
                        </a>
                        <bdi dir="ltr" className="text-mk-caption text-faint">
                            {shop.slug}.{shopHost}
                        </bdi>
                    </li>
                ))}
            </ul>
            {view.capped ? null : (
                <form action={action} onSubmit={onSubmit} noValidate className="mt-6" aria-busy={busy ? true : undefined}>
                    <Submit intent="new" busy={busy} label={strings.existing.create} />
                </form>
            )}
        </div>
    );
}

/** What the address line under the field says: a refusal, the live check's verdict, or nothing. */
function slugStatus(
    strings: SignupStrings,
    fieldError: SignupError | undefined,
    checking: boolean,
    verdict: SlugVerdict | null,
): { text: string; tone: "danger" | "success" | "muted" } | null {
    if (fieldError) return { text: errorText(strings, fieldError), tone: "danger" };
    if (checking) return { text: strings.shop.checking, tone: "muted" };
    if (!verdict) return null;
    if (verdict.available) return { text: strings.shop.available, tone: "success" };
    return verdict.reason ? { text: strings.shop.reasons[verdict.reason], tone: "danger" } : null;
}

const TONE = { danger: "text-danger", success: "text-success", muted: "text-muted-foreground" } as const;

/** Step 3: the shop's name and address, the address checked live (debounced 300 ms) with suggestions as chips. */
function ShopStep({
    strings,
    action,
    onSubmit,
    busy,
    error,
    onEdit,
    view,
    shopHost,
}: StepProps & { view: Extract<SignupView, { step: "shop" }>; shopHost: string }) {
    const field = error ? errorField(error.code) : null;
    const slugRef = useRef<HTMLInputElement>(null);
    const [slug, setSlug] = useState(normaliseSlugInput(view.slug ?? ""));
    const [checking, setChecking] = useState(false);
    const [verdict, setVerdict] = useState<SlugVerdict | null>(null);
    const timer = useRef(0);
    const seq = useRef(0);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    /** Asks E2 about the address 300 ms after the last keystroke; a stale answer is dropped. */
    const check = (raw: string) => {
        const value = normaliseSlugInput(raw);
        setSlug(value);
        window.clearTimeout(timer.current);
        const id = ++seq.current;
        if (!value) {
            setChecking(false);
            setVerdict(null);
            return;
        }
        setChecking(true);
        timer.current = window.setTimeout(() => {
            checkSlug(value)
                .catch(() => null)
                .then((answer) => {
                    if (id !== seq.current) return;
                    setChecking(false);
                    setVerdict(answer);
                });
        }, 300);
    };

    const slugError = field === "slug" ? error : undefined;
    const status = slugStatus(strings, slugError, checking, verdict);
    const suggestions = verdict && !verdict.available ? verdict.suggestions : slugError ? (view.suggestions ?? []) : [];

    const pickSuggestion = (value: string) => {
        if (slugRef.current) {
            slugRef.current.value = value;
            slugRef.current.focus();
        }
        if (slugError) onEdit();
        check(value);
    };

    return (
        <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
            <label htmlFor="signup-shopName" className={LABEL}>
                {strings.shop.nameLabel}
            </label>
            <input
                id="signup-shopName"
                name="shop_name"
                type="text"
                autoComplete="organization"
                required
                maxLength={60}
                placeholder={strings.shop.namePlaceholder}
                defaultValue={view.shopName}
                aria-invalid={field === "shopName" ? true : undefined}
                aria-describedby={field === "shopName" ? "signup-shopName-error" : undefined}
                onInput={field === "shopName" ? onEdit : undefined}
                className={FIELD}
            />
            <FieldError id="signup-shopName-error" text={field === "shopName" && error ? errorText(strings, error) : ""} />

            <label htmlFor="signup-slug" className={`${LABEL} mt-5`}>
                {strings.shop.slugLabel}
            </label>
            <input
                id="signup-slug"
                ref={slugRef}
                name="slug"
                type="text"
                dir="ltr"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                maxLength={100}
                placeholder={strings.shop.slugPlaceholder}
                defaultValue={view.slug}
                aria-invalid={slugError ? true : undefined}
                aria-describedby="signup-slug-preview signup-slug-hint signup-slug-status"
                onInput={(event) => {
                    if (slugError) onEdit();
                    check(event.currentTarget.value);
                }}
                onBlur={(event) => {
                    const value = normaliseSlugInput(event.currentTarget.value);
                    if (value !== event.currentTarget.value) event.currentTarget.value = value;
                }}
                className={`${FIELD} text-end`}
            />
            <p id="signup-slug-preview" className="mt-2 text-mk-small text-muted-foreground">
                {fillBdi(strings.shop.preview, "host", `${slug || strings.shop.slugPlaceholder}.${shopHost}`)}
            </p>
            <p id="signup-slug-hint" className={HINT}>
                {strings.shop.slugHint}
            </p>
            <p
                id="signup-slug-status"
                aria-live="polite"
                className={`mt-2 text-mk-small empty:hidden ${status ? TONE[status.tone] : ""}`}
            >
                {status?.text ?? ""}
            </p>
            {suggestions.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-mk-caption text-faint">{strings.shop.suggestions}</span>
                    {suggestions.map((suggestion) => (
                        <button
                            key={suggestion}
                            type="button"
                            onClick={() => pickSuggestion(suggestion)}
                            aria-label={strings.shop.useSuggestion.replace("{slug}", suggestion)}
                            className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-3.5 text-mk-small text-foreground mk-focus-ring mk-hover:border-border-strong"
                        >
                            <bdi dir="ltr" lang="en">
                                {suggestion}
                            </bdi>
                        </button>
                    ))}
                </div>
            ) : null}

            <div className="mt-6">
                <Submit intent="create" busy={busy} label={strings.shop.submit} busyLabel={strings.shop.sending} />
            </div>
        </form>
    );
}

/** «شروع دوباره» under the later steps: drops the flow (the cookie) and goes back to the number. */
function RestartForm({ strings, action, onSubmit }: Pick<StepProps, "strings" | "action" | "onSubmit">) {
    return (
        <form action={action} onSubmit={onSubmit} noValidate className="mt-4">
            <button type="submit" name="intent" value="restart" className={LINK_BUTTON}>
                {strings.restart}
            </button>
        </form>
    );
}

/** The form-level line under the step, above «شروع دوباره»: refusals that belong to no single field, with their next action. */
function StatusLine({ strings, error }: { strings: SignupStrings; error: SignupError | undefined }) {
    const formLevel =
        error && errorField(error.code) === null && error.code !== "E_SIGNUP_PAUSED" && error.code !== "E_HANDOFF"
            ? error
            : undefined;
    return (
        <p id="signup-status" aria-live="polite" className="mt-4 text-mk-small text-danger empty:hidden">
            {formLevel ? errorText(strings, formLevel) : ""}
            {formLevel?.code === "E_SIGNUP_SMS_UNAVAILABLE" ? (
                <>
                    {" "}
                    <a href={strings.leadHref} className={TEXT_LINK_CLASSES}>
                        {strings.contact}
                    </a>
                </>
            ) : null}
        </p>
    );
}

/**
 * The signup island (PLAN P9.2): one client component for the whole of `/signup`, rendering each
 * step as a real `<form>` posting to `signupAction`, so the page works without JavaScript (the
 * action answers each native submit with a 303 back to `/signup`, which picks the step from the
 * signup cookie). Once hydrated it submits in place: the submitter's `intent`, `js=1` and, on the
 * number step, the hydration time (the API's 2 s bot check) are added, and the answer renders here.
 *
 * - Focus: after each answer, to the field a refusal names (`aria-invalid`, described by its
 *   `aria-live="polite"` line), otherwise to the new step's heading.
 * - Buttons are `aria-disabled` while a submit is in flight, never `disabled`, and a second submit is
 *   held, so a double click sends one request (E5's `Idempotency-Key` covers the rest).
 * - «ساخت فروشگاه» switches to the building screen at once (the hero's empty dashboard, the shop
 *   name typing into the brand cell); on 201 the action has checked the handoff URL, and the island
 *   leaves with `location.assign`.
 *
 * Class strings are written out so `tailwind-merge` stays out of the island.
 */
export function SignupFlow({ strings, initial, from, utm, shopHost, adminOrigin, building }: SignupFlowProps) {
    const [state, formAction, pending] = useActionState(signupAction, initial);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const mountedAt = useRef(0);
    const lastAnswer = useRef(initial.n ?? 0);
    const [intent, setIntent] = useState<string | null>(null);
    const [submittedName, setSubmittedName] = useState("");
    /** The answer whose field error the visitor has started correcting. */
    const [dismissed, setDismissed] = useState<SignupState | null>(null);

    useEffect(() => {
        mountedAt.current = Date.now();
    }, []);

    useEffect(() => {
        const n = state.n ?? 0;
        if (n === lastAnswer.current) return;
        lastAnswer.current = n;
        const field = state.error ? errorField(state.error.code) : null;
        const target = field ? document.getElementById(`signup-${field}`) : null;
        (target ?? headingRef.current)?.focus();
    }, [state]);

    useEffect(() => {
        if (state.view.step === "building") window.location.assign(state.view.handoffUrl);
    }, [state.view]);

    const busy = pending ? intent : null;

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (pending) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = submitter ? new FormData(event.currentTarget, submitter) : new FormData(event.currentTarget);
        data.set("js", "1");
        const next = String(data.get("intent") ?? "");
        if (next === "phone" && mountedAt.current > 0) data.set("form_started_at", String(mountedAt.current));
        if (next === "create") setSubmittedName(String(data.get("shop_name") ?? "").trim());
        setIntent(next);
        startTransition(() => formAction(data));
    };

    const error = dismissed === state ? undefined : state.error;
    const step: StepProps = { strings, action: formAction, onSubmit, busy, error, onEdit: () => setDismissed(state) };
    const view: SignupView =
        pending && intent === "create" ? { step: "building", shopName: submittedName, handoffUrl: "" } : state.view;
    const isBuilding = view.step === "building";

    /** The building screen replaces the focused submit button, so focus (and the announcement) moves to its heading. */
    useEffect(() => {
        if (isBuilding) headingRef.current?.focus();
    }, [isBuilding]);

    if (view.step === "building") {
        return (
            <div className="flex flex-col items-center">
                <Header
                    strings={strings}
                    view={view}
                    title={strings.building.title}
                    lede={strings.building.lede}
                    headingRef={headingRef}
                    centred
                />
                <div className="mt-6 flex w-full justify-center max-md:mt-4">
                    <ShopNameContext.Provider value={view.shopName}>{building}</ShopNameContext.Provider>
                </div>
                <p className="sr-only">{strings.building.cropLabel}</p>
                {view.handoffUrl ? (
                    <a
                        href={view.handoffUrl}
                        className={`${TEXT_LINK_CLASSES} mt-6 inline-flex min-h-11 items-center text-mk-small`}
                    >
                        {strings.building.manual}
                    </a>
                ) : null}
            </div>
        );
    }

    if (view.step === "ready" || view.step === "paused") {
        const ready = view.step === "ready";
        const copy = ready ? strings.ready : strings.paused;
        return (
            <div>
                <Header strings={strings} view={view} title={copy.title} lede={copy.lede} headingRef={headingRef} />
                <a href={ready ? view.loginUrl : strings.leadHref} className={`${plainButtonClasses()} mt-8 w-full md:w-auto`}>
                    {ready ? strings.ready.login : strings.paused.cta}
                </a>
            </div>
        );
    }

    let title = strings.phone.title;
    let lede: ReactNode = strings.phone.lede;
    let body: ReactNode = null;
    let restart = false;
    if (view.step === "phone") {
        body = <PhoneStep {...step} view={view} from={from} utm={utm} />;
    } else if (view.step === "code") {
        title = strings.code.title;
        lede = fillBdi(strings.code.lede, "masked", view.masked);
        body = <CodeStep key={view.masked} {...step} view={view} />;
    } else if (view.step === "existing") {
        title = strings.existing.title;
        lede = strings.existing.lede;
        body = <ExistingStep {...step} view={view} shopHost={shopHost} adminOrigin={adminOrigin} />;
        restart = true;
    } else {
        title = strings.shop.title;
        lede = strings.shop.lede;
        body = <ShopStep key={`${state.n ?? 0}-${view.slug ?? ""}`} {...step} view={view} shopHost={shopHost} />;
        restart = true;
    }

    return (
        <div>
            <Header strings={strings} view={view} title={title} lede={lede} headingRef={headingRef} />
            <div className="mt-10 max-w-[40rem] rounded-xl border border-border bg-card p-8 max-md:mt-8 max-md:p-5">
                {body}
                <StatusLine strings={strings} error={error} />
                {restart ? <RestartForm {...step} /> : null}
            </div>
        </div>
    );
}
