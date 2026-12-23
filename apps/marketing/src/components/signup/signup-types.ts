import type { FormEvent } from "react";

import type { SignupError, SignupErrorCode, SlugReason, WaitStrings } from "#/lib/signup/flow";

/** Every string the flow prints, read on the server (`signupStrings`) and passed in: no catalog ships. */
export interface SignupStrings {
    phone: {
        title: string;
        lede: string;
        label: string;
        placeholder: string;
        hint: string;
        termsBefore: string;
        termsLink: string;
        termsJoin: string;
        privacyLink: string;
        termsAfter: string;
        newTab: string;
        honeypot: string;
        submit: string;
        sending: string;
        haveShop: string;
        signIn: string;
    };
    code: {
        title: string;
        /** «… به <bdi>{masked}</bdi> …», raw. */
        lede: string;
        label: string;
        edit: string;
        submit: string;
        sending: string;
        resend: string;
        /** «ارسال دوباره تا {n} ثانیهٔ دیگر», raw. */
        resendIn: string;
        resendReady: string;
        expired: string;
        sent: string;
    };
    existing: {
        title: string;
        lede: string;
        /** Said before each shop's name and address. */
        enter: string;
        entering: string;
        account: string;
        create: string;
        other: string;
    };
    kind: { title: string; lede: string; group: string; next: string; first: string; skip: string };
    shop: {
        title: string;
        lede: string;
        kindChosen: string;
        kindSkipped: string;
        changeKind: string;
        chooseKind: string;
        nameLabel: string;
        namePlaceholder: string;
        slugLabel: string;
        slugPlaceholder: string;
        slugHint: string;
        /** The dialog about a shop's own domain. */
        domain: Record<"open" | "title" | "lede" | "example" | "close", string> &
            /** The steps; `record`'s title holds «<bdi>{record}</bdi>» and `secure`'s body «<bdi>{secure}</bdi>», raw. */
            Record<"ask" | "record" | "secure", { title: string; body: string }>;
        checking: string;
        available: string;
        adjusted: string;
        suggestions: string;
        /** «استفاده از نشانی {slug}», raw. */
        useSuggestion: string;
        samples: string;
        samplesHint: string;
        submit: string;
        sending: string;
        reasons: Record<SlugReason, string>;
    };
    building: { title: string; lede: string; ledeSamples: string; manual: string };
    /** The lede is raw: «… «{name}» …». */
    entering: { title: string; lede: string };
    ready: { title: string; lede: string; login: string };
    paused: { title: string; lede: string; cta: string };
    preview: { label: string; name: string };
    wait: WaitStrings;
    errors: Record<SignupErrorCode, string>;
    termsHref: string;
    privacyHref: string;
}

/** What every step gets from the island. */
export interface StepProps {
    strings: SignupStrings;
    action: (data: FormData) => void;
    onSubmit: (event: FormEvent<HTMLFormElement>) => void;
    /** The intent in flight, if any: its button says what is happening and every other submit is held. */
    busy: string | null;
    /** The refusal on screen (cleared once the visitor edits the field it names). */
    error: SignupError | undefined;
    onEdit: () => void;
}

/** The shop step's answers. They live in the island, so going back a step, or proving the number again, loses nothing. */
export interface ShopDraft {
    name: string;
    slug: string;
    /** The visitor typed the address, so the name stops writing it. */
    slugEdited: boolean;
    samples: boolean;
}
