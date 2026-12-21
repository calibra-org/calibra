import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * The empty-state spot illustrations: one small, original line drawing per admin domain, drawn on
 * a 160×120 canvas with the same grammar so they read as one family.
 *
 * - A soft backdrop disc (`fill-illo-backdrop`), the object on paper (`fill-illo-paper`), one grey
 *   shade (`fill-illo-shade`), and a 1.75px muted line (`stroke-illo-line`, set once on the `<svg>`).
 * - One violet tint per drawing (`fill-illo-accent` / `stroke-illo-accent-line`), and only for a
 *   first-use state; the other intents pass `accent: false` and the tint falls back to the shade.
 * - Colours come only from the `--illo-*` tokens in `globals.css`, so light and dark both work.
 * - No text. Drawings whose meaning has a direction (the return arrow, the moving truck) set
 *   `directional` and mirror under `dir="rtl"`.
 */

export const EMPTY_ILLUSTRATION_NAMES = [
    "orders",
    "returns",
    "products",
    "customers",
    "coupons",
    "media",
    "search",
    "notifications",
    "analytics",
    "shipping",
    "location",
    "pages",
    "posts",
    "reviews",
    "messages",
    "support",
    "payments",
    "receipt",
    "activity",
    "categories",
    "files",
    "generic",
] as const;

export type EmptyIllustrationName = (typeof EMPTY_ILLUSTRATION_NAMES)[number];

/** The two accent classes a drawing uses; both fall back to the neutral shade when the accent is off. */
interface Accent {
    /** Accent fill. */
    a: string;
    /** Accent line. */
    l: string;
}

interface IllustrationDef {
    draw: (accent: Accent) => ReactNode;
    /** Mirror under `dir="rtl"` (the drawing points somewhere). */
    directional?: boolean;
}

const P = "fill-illo-paper";
const S = "fill-illo-shade";

/** The backdrop disc and two quiet sparkles every drawing shares. */
function Backdrop() {
    return (
        <>
            <circle cx="80" cy="60" r="46" className="fill-illo-backdrop" stroke="none" />
            <circle cx="33" cy="33" r="3" />
            <path d="M129 24v10M124 29h10" />
        </>
    );
}

const TICKET = "M48 40h64a4 4 0 0 1 4 4v10a6 6 0 0 0 0 12v10a4 4 0 0 1-4 4H48a4 4 0 0 1-4-4V66a6 6 0 0 0 0-12V44a4 4 0 0 1 4-4Z";

export const EMPTY_ILLUSTRATIONS: Record<EmptyIllustrationName, IllustrationDef> = {
    orders: {
        draw: ({ a }) => (
            <>
                <path d="M48 52 80 64v32L48 84Z" className={P} />
                <path d="M80 64l32-12v32L80 96Z" className={S} />
                <path d="M48 52 80 40l32 12-32 12Z" className={P} />
                <path d="M68 44.5 60 47.5l32 12 8-3Z" className={a} />
                <path d="M92 59.5l8-3v32l-8 3Z" className={a} />
                <path d="M55 68l14 5.3M55 74l8 3" />
            </>
        ),
    },
    returns: {
        directional: true,
        draw: ({ l }) => (
            <>
                <rect x="66" y="54" width="44" height="36" rx="3" className={P} />
                <rect x="62" y="46" width="52" height="10" rx="2" className={S} />
                <path d="M84 46v44" />
                <path d="M58 70H44a10 10 0 0 1 0-20h12" className={l} strokeWidth="2.5" fill="none" />
                <path d="M51 44l6 6-6 6" className={l} strokeWidth="2.5" fill="none" />
            </>
        ),
    },
    products: {
        draw: ({ a }) => (
            <>
                <path d="M54 34h30l22 22-26 26-30-30V38a4 4 0 0 1 4-4Z" className={S} transform="rotate(-8 80 58)" />
                <path d="M58 40h32l22 22-28 28-30-30V44a4 4 0 0 1 4-4Z" className={P} />
                <circle cx="68" cy="50" r="4.5" className="fill-illo-backdrop" />
                <rect x="70" y="62" width="20" height="5" rx="2.5" className={S} stroke="none" />
                <rect x="76" y="71" width="14" height="8" rx="4" className={a} />
                <path d="M65 46c-6-10-2-18 8-20" fill="none" />
            </>
        ),
    },
    customers: {
        draw: ({ a }) => (
            <>
                <circle cx="99" cy="47" r="9" className={a} />
                <path d="M82 88a17 17 0 0 1 34 0Z" className={a} />
                <circle cx="72" cy="50" r="12" className={P} />
                <path d="M48 94a24 24 0 0 1 48 0Z" className={P} />
                <path d="M66 74l6 6 6-6" />
            </>
        ),
    },
    coupons: {
        draw: ({ a }) => (
            <>
                <path d={TICKET} className={P} />
                <path d="M94 40h18a4 4 0 0 1 4 4v10a6 6 0 0 0 0 12v10a4 4 0 0 1-4 4H94Z" className={a} stroke="none" />
                <path d={TICKET} fill="none" />
                <path d="M94 43v34" strokeDasharray="3 4" />
                <circle cx="62" cy="53" r="3.5" />
                <circle cx="76" cy="67" r="3.5" />
                <path d="M77 51 61 69" />
            </>
        ),
    },
    media: {
        draw: ({ a }) => (
            <>
                <rect x="52" y="32" width="66" height="50" rx="5" className={S} transform="rotate(8 85 57)" />
                <rect x="44" y="38" width="66" height="50" rx="5" className={P} />
                <path d="M50 82l18-20 12 12 8-8 16 16Z" className={S} strokeLinejoin="round" />
                <circle cx="94" cy="54" r="6" className={a} />
            </>
        ),
    },
    search: {
        draw: () => (
            <>
                <path d="M88 70l18 18" strokeWidth="7" />
                <path d="M88 70l18 18" className="stroke-illo-paper" strokeWidth="3.5" />
                <circle cx="72" cy="54" r="22" className={P} />
                <circle cx="72" cy="54" r="15" className={S} stroke="none" />
                <path d="M63 47a12 12 0 0 1 9-5" fill="none" className="stroke-illo-paper" strokeWidth="2.5" />
            </>
        ),
    },
    notifications: {
        draw: ({ a }) => (
            <>
                <path d="M72 84a8 8 0 0 0 16 0" className={S} />
                <path
                    d="M80 32a4 4 0 0 1 4 4v1.5A20 20 0 0 1 100 57v13l7 10H53l7-10V57a20 20 0 0 1 16-19.5V36a4 4 0 0 1 4-4Z"
                    className={P}
                />
                <circle cx="101" cy="40" r="7" className={a} />
                <path d="M47 50q-5 8 0 16M113 58q5 8 0 16" fill="none" />
            </>
        ),
    },
    analytics: {
        draw: ({ a }) => (
            <>
                <rect x="42" y="34" width="76" height="56" rx="5" className={P} />
                <rect x="53" y="66" width="9" height="14" rx="2" className={S} />
                <rect x="67" y="56" width="9" height="24" rx="2" className={S} />
                <rect x="81" y="62" width="9" height="18" rx="2" className={S} />
                <rect x="95" y="46" width="9" height="34" rx="2" className={a} />
                <path d="M50 80h58" />
            </>
        ),
    },
    shipping: {
        directional: true,
        draw: ({ a }) => (
            <>
                <rect x="42" y="44" width="50" height="34" rx="3" className={P} />
                <path d="M92 54h14l10 11v13H92Z" className={S} />
                <path d="M96 58h8l6 7H96Z" className={a} />
                <circle cx="58" cy="80" r="7" className={P} />
                <circle cx="102" cy="80" r="7" className={P} />
                <path d="M27 54h8M23 62h12M27 70h8" />
            </>
        ),
    },
    location: {
        draw: ({ a }) => (
            <>
                <ellipse cx="80" cy="94" rx="18" ry="4.5" className={S} stroke="none" />
                <path d="M80 94S58 72 58 55a22 22 0 0 1 44 0c0 17-22 39-22 39Z" className={P} />
                <circle cx="80" cy="55" r="8" className={a} />
            </>
        ),
    },
    pages: {
        draw: ({ a }) => (
            <>
                <path d="M58 30h32l16 16v46a4 4 0 0 1-4 4H58a4 4 0 0 1-4-4V34a4 4 0 0 1 4-4Z" className={P} />
                <path d="M90 30v12a4 4 0 0 0 4 4h12" className={S} />
                <rect x="62" y="54" width="36" height="4" rx="2" className={S} stroke="none" />
                <rect x="62" y="62" width="28" height="4" rx="2" className={S} stroke="none" />
                <rect x="62" y="72" width="24" height="14" rx="2" className={a} />
            </>
        ),
    },
    /** An open magazine: a picture and a headline on the right page, text lines on the left. */
    posts: {
        draw: ({ a }) => (
            <>
                <path d="M80 36c-9-5-22-6-34-4v58c12-2 25-1 34 4Z" className={P} strokeLinejoin="round" />
                <path d="M80 36c9-5 22-6 34-4v58c-12-2-25-1-34 4Z" className={P} strokeLinejoin="round" />
                <path d="M80 36v58" className={S} />
                <rect x="86" y="40" width="22" height="16" rx="2" className={a} />
                <rect x="86" y="62" width="22" height="4" rx="2" className={S} stroke="none" />
                <rect x="86" y="70" width="16" height="4" rx="2" className={S} stroke="none" />
                <rect x="52" y="44" width="22" height="4" rx="2" className={S} stroke="none" />
                <rect x="52" y="54" width="18" height="4" rx="2" className={S} stroke="none" />
                <rect x="52" y="64" width="22" height="4" rx="2" className={S} stroke="none" />
                <rect x="52" y="74" width="14" height="4" rx="2" className={S} stroke="none" />
            </>
        ),
    },
    reviews: {
        draw: ({ a }) => (
            <>
                <path d="M50 36h60a6 6 0 0 1 6 6v30a6 6 0 0 1-6 6H76L63 89V78H50a6 6 0 0 1-6-6V42a6 6 0 0 1 6-6Z" className={P} />
                <path
                    d="M80 46.5l3 6.3 6.9.9-5 4.8 1.2 6.8-6.1-3.3-6.1 3.3 1.2-6.8-5-4.8 6.9-.9Z"
                    className={a}
                    strokeLinejoin="round"
                />
            </>
        ),
    },
    messages: {
        draw: ({ a }) => (
            <>
                <rect x="42" y="40" width="76" height="48" rx="5" className={P} />
                <path d="M45 43l35 25 35-25" className={S} strokeLinejoin="round" />
                <circle cx="114" cy="40" r="7" className={a} />
            </>
        ),
    },
    /** Raayti Support: a speech bubble answered by a smaller one, the reply marked with the tint. */
    support: {
        draw: ({ a }) => (
            <>
                <path
                    d="M40 38h56a6 6 0 0 1 6 6v26a6 6 0 0 1-6 6H62l-12 10v-10H40a6 6 0 0 1-6-6V44a6 6 0 0 1 6-6Z"
                    className={P}
                    strokeLinejoin="round"
                />
                <rect x="44" y="50" width="40" height="4" rx="2" className={S} stroke="none" />
                <rect x="44" y="59" width="28" height="4" rx="2" className={S} stroke="none" />
                <path
                    d="M84 62h38a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5h-4v8l-10-8H84a5 5 0 0 1-5-5V67a5 5 0 0 1 5-5Z"
                    className={a}
                    strokeLinejoin="round"
                />
                <path d="M92 76l5 5 10-10" strokeLinecap="round" strokeLinejoin="round" />
            </>
        ),
        directional: true,
    },
    payments: {
        draw: ({ a }) => (
            <>
                <rect x="48" y="32" width="76" height="48" rx="6" className={S} transform="rotate(-8 86 56)" />
                <rect x="38" y="42" width="80" height="50" rx="6" className={P} />
                <path d="M38 54h80v9H38Z" className={S} stroke="none" />
                <rect x="48" y="71" width="15" height="11" rx="2" className={a} />
                <rect x="70" y="75" width="36" height="4" rx="2" className={S} stroke="none" />
            </>
        ),
    },
    receipt: {
        draw: ({ a }) => (
            <>
                <path d="M56 30h48v62l-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4Z" className={P} strokeLinejoin="round" />
                <rect x="64" y="42" width="32" height="4" rx="2" className={S} stroke="none" />
                <rect x="64" y="51" width="24" height="4" rx="2" className={S} stroke="none" />
                <rect x="64" y="60" width="28" height="4" rx="2" className={S} stroke="none" />
                <path d="M64 70h32" strokeDasharray="2 3" />
                <rect x="78" y="75" width="18" height="6" rx="3" className={a} />
            </>
        ),
    },
    activity: {
        draw: ({ a, l }) => (
            <>
                <circle cx="80" cy="60" r="28" className={P} />
                <path d="M80 36v4M80 80v4M56 60h4M100 60h4" />
                <path d="M80 46v14l10 7" className={l} strokeWidth="2.5" fill="none" />
                <circle cx="80" cy="60" r="3" className={a} />
            </>
        ),
    },
    categories: {
        draw: ({ a }) => (
            <>
                <path d="M46 42a4 4 0 0 1 4-4h18l6 6h38a4 4 0 0 1 4 4v38a4 4 0 0 1-4 4H50a4 4 0 0 1-4-4Z" className={S} />
                <path d="M42 54a4 4 0 0 1 4-4h70a4 4 0 0 1 4 4l-4 34a4 4 0 0 1-4 4H50a4 4 0 0 1-4-4Z" className={P} />
                <rect x="70" y="62" width="22" height="8" rx="4" className={a} />
            </>
        ),
    },
    files: {
        draw: ({ a }) => (
            <>
                <rect x="48" y="32" width="64" height="58" rx="4" className={P} />
                <path d="M48 36a4 4 0 0 1 4-4h56a4 4 0 0 1 4 4v10H48Z" className={a} />
                <path d="M48 60h64M48 75h64M70 46v44M92 46v44" />
            </>
        ),
    },
    generic: {
        draw: ({ a }) => (
            <>
                <rect x="60" y="30" width="40" height="34" rx="3" className={a} />
                <path d="M66 40h28M66 48h20" />
                <path d="M44 64l12-22h48l12 22v20a4 4 0 0 1-4 4H48a4 4 0 0 1-4-4Z" className={P} />
                <path d="M44 64h20l4 8h24l4-8h20" className={S} strokeLinejoin="round" />
            </>
        ),
    },
};

const ACCENT_ON: Accent = { a: "fill-illo-accent", l: "stroke-illo-accent-line" };
const ACCENT_OFF: Accent = { a: S, l: "" };

export interface EmptyIllustrationProps {
    name: EmptyIllustrationName;
    /** The violet tint. On for a first-use state only; no-results and all-clear stay neutral. */
    accent?: boolean;
    className?: string;
}

/** One drawing from {@link EMPTY_ILLUSTRATIONS}, decorative (`aria-hidden`), sized by `className`. */
export function EmptyIllustration({ name, accent = true, className }: EmptyIllustrationProps) {
    const def = EMPTY_ILLUSTRATIONS[name];
    return (
        <svg
            viewBox="0 0 160 120"
            aria-hidden="true"
            focusable="false"
            data-illustration={name}
            fill="none"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn("stroke-illo-line", def.directional === true && "rtl:-scale-x-100", className)}
        >
            <Backdrop />
            {def.draw(accent ? ACCENT_ON : ACCENT_OFF)}
        </svg>
    );
}
