"use client";

import { suggestShopSlug } from "@raayti/shared/shop-slug";
import {
    type FormEvent,
    type ReactNode,
    startTransition,
    useActionState,
    useCallback,
    useEffect,
    useEffectEvent,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";

import { rememberKind, signupAction } from "#/app/[locale]/(flow)/signup/actions";
import { plainButtonClasses } from "#/components/cta/button-classes";
import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import type { PreviewKind } from "#/content/shop-kinds";
import { normalizeIranianMobile } from "#/lib/phone";
import {
    CODE_LENGTH,
    type ShopKind,
    type SignupError,
    type SignupRef,
    type SignupState,
    type SignupView,
    type Utm,
    errorField,
    normaliseCode,
    readShopKind,
} from "#/lib/signup/flow";
import { isStaleActionError } from "#/lib/stale-action";
import type { PreviewStrings } from "#/mocks/signup-preview/preview-strings";
import { StorefrontPreview, firstPictures } from "#/mocks/signup-preview/storefront-preview";

import { CodeStep } from "./code-step";
import { ExistingStep } from "./existing-step";
import { KindStep } from "./kind-step";
import { StepHeader, errorText, fillBdi } from "./parts";
import { PhoneStep } from "./phone-step";
import { ShopStep } from "./shop-step";
import type { ShopDraft, SignupStrings, StepProps } from "./signup-types";
import { useStepHistory } from "./use-step-history";

export type { SignupStrings } from "./signup-types";

interface SignupFlowProps {
    strings: SignupStrings;
    initial: SignupState;
    /** Where the visitor came from (`?ref=`), stored with the flow and sent with E5. */
    from: SignupRef | null;
    utm: Utm | null;
    /** The shops' host suffix (`<slug>.raayti.com`). */
    shopHost: string;
    /** The one admin origin (`dashboard.raayti.com` over https): every sign-in link. */
    adminOrigin: string;
    kinds: PreviewKind[];
    preview: PreviewStrings;
    /** The site's logo linking home, rendered on the server. */
    logo: ReactNode;
}

/** How far along the thin line is; it says "nearly there", never a count. */
const PROGRESS: Record<SignupView["step"], number> = {
    phone: 0.12,
    code: 0.34,
    existing: 0.5,
    kind: 0.56,
    shop: 0.78,
    building: 0.96,
    entering: 0.96,
    ready: 1,
    paused: 0,
};

/** The field each step wants the visitor in; the other steps take the focus on their heading. */
const STEP_FIELD: Partial<Record<SignupView["step"], string>> = { code: "signup-code", shop: "signup-shopName" };

/**
 * Applies `change` as a view transition, so the preview's window travels from beside the form to the
 * middle of the building screen in one move. Where the browser has none, or the visitor asked for
 * less motion, the change is simply made.
 */
function morph(change: () => void) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.startViewTransition) change();
    else document.startViewTransition(() => flushSync(change));
}

/**
 * The action, with a dropped connection answered like a server that is down: the step, and everything
 * typed in it, stays. Sending again is safe, a repeated create carries the same `Idempotency-Key`. A
 * page from an older deploy still goes to the error screen, which reloads it.
 */
async function submitSignup(previous: SignupState, form: FormData): Promise<SignupState> {
    try {
        return await signupAction(previous, form);
    } catch (error) {
        if (isStaleActionError(error)) throw error;
        return { ...previous, n: (previous.n ?? 0) + 1, error: { code: "E_DOWN" } };
    }
}

/** What the island can tell without asking the server: the refusals a round trip would only repeat. */
function problemWith(intent: string, data: FormData): SignupError | null {
    if (intent === "phone" && !normalizeIranianMobile(String(data.get("phone") ?? ""))) return { code: "E_PHONE_INVALID" };
    if (intent === "verify" && normaliseCode(String(data.get("code") ?? "")).length !== CODE_LENGTH) {
        return { code: "E_INVALID_OTP" };
    }
    if (intent === "create") {
        const name = String(data.get("shop_name") ?? "").trim();
        if (name.length < 2 || name.length > 60) return { code: "E_SHOP_NAME_INVALID" };
        if (!data.get("slug")) return { code: "E_SLUG_INVALID" };
    }
    return null;
}

/** The draft with what the visitor typed before hydration; an address they left empty is written from the name. */
function typedDraft(draft: ShopDraft, name: string, slug: string): ShopDraft {
    const slugEdited = slug !== "" && (draft.slugEdited || slug !== draft.slug);
    return { ...draft, name, slug: slug || suggestShopSlug(name), slugEdited };
}

/** The two kind steps are one server view to the island: it moves between them by itself. */
const isShopWork = (view: SignupView) => view.step === "kind" || view.step === "shop";

/**
 * The sign-up island: one client component for the whole of `/signup`. Each step is a real `<form>`
 * posting to `signupAction`, so the page works without JavaScript (the action answers a native submit
 * with a 303 back to `/signup`, which picks the step from the signup cookie). Once hydrated it submits
 * in place: the submitter's `intent`, `js=1` and, on the number step, the hydration time (the API's
 * 2 s bot check) are added, and the answer renders here.
 *
 * - **One question per screen.** The kind of shop needs no server, so choosing it moves on at once and
 *   the cookie is told in the background (`rememberKind`).
 * - **Nothing typed is lost.** The shop's answers live here (`draft`, `kind`), so going back, a taken
 *   address or proving the number again after a timeout returns to them as they were.
 * - **The preview** beside the form is fed by the same state: the kind just chosen, the name and
 *   address as they are typed, the samples switch. The building screen is that same window, larger.
 * - **Focus** goes to the field a refusal names, else to the field the new step asks for, else to its
 *   heading. Buttons are `aria-disabled` while a submit is in flight, never `disabled`, and a second
 *   submit is held (E5's `Idempotency-Key` covers the rest).
 *
 * Class strings are written out so `tailwind-merge` stays out of the island; the page's own layout is
 * in `signup.css`.
 */
export function SignupFlow({ strings, initial, from, utm, shopHost, adminOrigin, kinds, preview, logo }: SignupFlowProps) {
    const [state, submit, pending] = useActionState(submitSignup, initial);
    /** What the forms post to before the island runs: only the server action itself works without JavaScript. */
    const [, formAction] = useActionState(signupAction, initial);
    const [intent, setIntent] = useState<string | null>(null);
    const [entering, setEntering] = useState<string | null>(null);
    const [error, setError] = useState<SignupError | undefined>(initial.error);

    const start = initial.view.step === "shop" ? initial.view : undefined;
    const [draft, setDraft] = useState<ShopDraft>({
        name: start?.shopName ?? "",
        slug: start?.slug ?? "",
        slugEdited: Boolean(start?.slug) && initial.error?.code !== "E_SLUG_CONFIRM",
        samples: start?.samples ?? true,
    });
    const [kind, setKind] = useState<ShopKind | null | undefined>(start?.kind);
    /** Where the visitor is between the kind and the shop, once they moved without the server. */
    const [local, setLocal] = useState<"kind" | "shop" | null>(null);
    /** The tile chosen on the kind step and not taken yet. */
    const [picked, setPicked] = useState<ShopKind | null>(null);
    /** The answer count when «ساخت فروشگاه» was pressed: until the next answer, the building screen shows. */
    const [building, setBuilding] = useState<number | null>(null);

    const headingRef = useRef<HTMLHeadingElement>(null);
    const mountedAt = useRef(0);
    const count = state.n ?? 0;

    let view: SignupView = state.view;
    if (isShopWork(view)) {
        const at = local ?? (kind === undefined ? view.step : "shop");
        const answered = view.step === "shop" ? view : undefined;
        view = at === "kind" ? { step: "kind" } : { step: "shop", kind: kind ?? null, suggestions: answered?.suggestions };
    }
    const isBuilding = view.step === "building" || building === count;
    const step = isBuilding ? "building" : view.step;

    const onDraft = useCallback((change: Partial<ShopDraft>) => setDraft((current) => ({ ...current, ...change })), []);

    /** Moves the focus once the change that asked for it is on screen. */
    const [focusAsk, setFocusAsk] = useState(0);
    /** A new answer: its refusal shows, and the focus follows it. */
    const [seen, setSeen] = useState(count);
    if (seen !== count) {
        setSeen(count);
        setError(state.error);
        setFocusAsk((ask) => ask + 1);
    }
    const focusTarget = useRef<() => void>(() => undefined);
    useEffect(() => {
        focusTarget.current = () => {
            const field = error ? errorField(error.code) : null;
            const id = field ? `signup-${field}` : STEP_FIELD[step];
            const target = (id ? document.getElementById(id) : null) ?? headingRef.current;
            target?.focus();
        };
    });
    useEffect(() => {
        if (focusAsk > 0) focusTarget.current();
    }, [focusAsk]);

    useEffect(() => {
        mountedAt.current = Date.now();
        /** What was typed into the server's form before the island ran: the inputs still hold it, the draft does not. */
        const name = document.querySelector<HTMLInputElement>("#signup-shopName")?.value;
        const slug = document.querySelector<HTMLInputElement>("#signup-slug")?.value ?? "";
        // oxlint-disable-next-line react/set-state-in-effect -- reads the DOM once at hydration, which no render can
        if (name) setDraft((now) => (now.name === name && now.slug === slug ? now : typedDraft(now, name, slug)));
        /** A mouse or trackpad visitor can start typing at once; on a phone the keyboard would hide the page. */
        const phone = document.querySelector<HTMLInputElement>("#signup-phone");
        if (phone && document.activeElement === document.body && window.matchMedia("(hover: hover)").matches) phone.focus();
    }, []);

    const handoffUrl = state.view.step === "building" || state.view.step === "entering" ? state.view.handoffUrl : null;
    useEffect(() => {
        if (handoffUrl) window.location.assign(handoffUrl);
    }, [handoffUrl]);
    /** Back from the dashboard into a page the browser kept alive: its one-time link is spent, so start clean. */
    useEffect(() => {
        const onShow = (event: PageTransitionEvent) => {
            if (event.persisted && handoffUrl) window.location.reload();
        };
        window.addEventListener("pageshow", onShow);
        return () => window.removeEventListener("pageshow", onShow);
    }, [handoffUrl]);

    /** On a wide screen a tile dresses the preview at once: its shop's first pictures are fetched ahead of the tap. */
    useEffect(() => {
        if (step !== "kind" || !window.matchMedia("(min-width: 1024px)").matches) return;
        const timer = window.setTimeout(() => {
            for (const src of kinds.flatMap(firstPictures)) new Image().src = src;
        }, 400);
        return () => window.clearTimeout(timer);
    }, [step, kinds]);

    const send = (data: FormData, next: string) => {
        data.set("js", "1");
        data.set("intent", next);
        if (next === "phone" && mountedAt.current > 0) data.set("form_started_at", String(mountedAt.current));
        setIntent(next);
        startTransition(() => submit(data));
    };

    const goTo = (target: "kind" | "shop") => {
        setPicked(null);
        setError(undefined);
        setLocal(target);
        setFocusAsk((ask) => ask + 1);
    };

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (pending) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = submitter ? new FormData(event.currentTarget, submitter) : new FormData(event.currentTarget);
        const next = String(data.get("intent") ?? "");

        if (next === "kind") {
            const chosen = readShopKind(data.get("shop_kind"));
            setKind(chosen);
            goTo("shop");
            rememberKind(chosen).catch(() => undefined);
            return;
        }
        if (next === "kind_edit") {
            goTo("kind");
            return;
        }
        const problem = problemWith(next, data);
        if (problem) {
            setError(problem);
            setFocusAsk((ask) => ask + 1);
            return;
        }
        if (next === "enter") setEntering(String(data.get("shop") ?? ""));
        if (next === "create") morph(() => setBuilding(count));
        send(data, next);
    };

    /** Back from the code waits for an answer in flight; if that answer moved on, there is nothing to leave. */
    const leaving = useRef(false);
    const leave = useEffectEvent(() => {
        leaving.current = false;
        if (step === "code") send(new FormData(), "edit");
    });
    useEffect(() => {
        if (leaving.current && !pending) leave();
    }, [pending]);

    useStepHistory(
        step,
        () => {
            if (step === "shop") goTo("kind");
            else if (step === "code" && pending) leaving.current = true;
            else if (step === "code") send(new FormData(), "edit");
        },
        () => {
            if (step === "kind" && kind !== undefined) goTo("shop");
        },
    );

    /** The building screen replaces the focused button, so the focus (and the announcement) moves to its heading. */
    useEffect(() => {
        if (isBuilding) headingRef.current?.focus();
    }, [isBuilding]);

    const busy = pending ? intent : null;
    const props: StepProps = { strings, action: formAction, onSubmit, busy, error, onEdit: () => setError(undefined) };
    const shown = kinds.find((entry) => entry.key === (picked ?? kind ?? "other")) ?? kinds[0];

    let title: string;
    let lede: ReactNode;
    let body: ReactNode = null;
    if (isBuilding) {
        title = strings.building.title;
        lede = draft.samples ? strings.building.ledeSamples : strings.building.lede;
    } else if (view.step === "phone") {
        ({ title, lede } = strings.phone);
        body = <PhoneStep {...props} view={view} from={from} utm={utm} signInHref={`${adminOrigin}/`} />;
    } else if (view.step === "code") {
        title = strings.code.title;
        lede = fillBdi(strings.code.lede, "masked", view.masked);
        body = <CodeStep key={view.masked} {...props} view={view} now={state.now ?? view.sentAt} />;
    } else if (view.step === "existing") {
        ({ title, lede } = strings.existing);
        body = <ExistingStep {...props} view={view} shopHost={shopHost} adminOrigin={adminOrigin} entering={entering} />;
    } else if (view.step === "kind") {
        ({ title, lede } = strings.kind);
        body = <KindStep {...props} kinds={kinds} chosen={picked ?? kind} onPick={setPicked} />;
    } else if (view.step === "shop") {
        ({ title, lede } = strings.shop);
        body = (
            <ShopStep
                {...props}
                view={view}
                kind={view.kind}
                kindLabel={kinds.find((entry) => entry.key === kind)?.label ?? null}
                shopHost={shopHost}
                draft={draft}
                onDraft={onDraft}
            />
        );
    } else if (view.step === "entering") {
        title = strings.entering.title;
        lede = strings.entering.lede.replace("{name}", view.shopName);
    } else {
        const ready = view.step === "ready";
        ({ title, lede } = ready ? strings.ready : strings.paused);
        body = (
            <a
                href={view.step === "ready" ? view.loginUrl : `${adminOrigin}/`}
                className={`${plainButtonClasses({ size: "xl" })} w-full`}
            >
                {ready ? strings.ready.login : strings.paused.cta}
            </a>
        );
    }

    const formLevel =
        error && errorField(error.code) === null && error.code !== "E_SIGNUP_PAUSED" && error.code !== "E_HANDOFF"
            ? error
            : undefined;

    return (
        <div className="su" data-step={step}>
            <span className="su-progress" aria-hidden="true" style={{ scale: `${PROGRESS[step]} 1` }} />
            <div className="su-side">
                <div className="su-top">{logo}</div>
                <div className="su-main">
                    <div key={step} className="su-step">
                        <StepHeader title={title} lede={lede} headingRef={headingRef} />
                        <p id="signup-status" aria-live="polite" className="-mt-2 mb-5 text-mk-small text-danger empty:hidden">
                            {formLevel ? errorText(strings, formLevel) : ""}
                        </p>
                        {body}
                        {handoffUrl ? (
                            <a
                                href={handoffUrl}
                                className={`${TEXT_LINK_CLASSES} su-manual inline-flex min-h-11 items-center text-mk-small`}
                            >
                                {strings.building.manual}
                            </a>
                        ) : null}
                    </div>
                </div>
            </div>
            <div className="su-stage">
                <p className="sr-only">{strings.preview.label}</p>
                <div className="su-window">
                    {shown ? (
                        <StorefrontPreview
                            strings={preview}
                            name={draft.name.trim() || strings.preview.name}
                            host={`${draft.slug || strings.shop.slugPlaceholder}.${shopHost}`}
                            kind={shown}
                            samples={draft.samples}
                        />
                    ) : null}
                </div>
            </div>
        </div>
    );
}
