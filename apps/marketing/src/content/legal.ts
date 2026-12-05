/**
 * The legal pages' publication state (PLAN §6 #13). Each stays `draft` until the owner's lawyer signs
 * the text off: a draft page carries the «پیش‌نویس» banner and `robots: noindex`. Flip one to `final`
 * only with the reviewed copy in place.
 */
export type LegalStatus = "draft" | "final";

export const legal = {
    terms: "draft",
    privacy: "draft",
    contact: "draft",
} as const satisfies Record<string, LegalStatus>;

export type LegalPage = keyof typeof legal;

/**
 * The enamad seal (PLAN §6 #14): `null` until raayti.com is issued one and its embed terms are
 * confirmed (P7 adds its origin to the CSP). The footer reserves its 120×120 place only once it
 * exists; an empty box on a public page reads as broken.
 */
export const enamad: { href: string; imageSrc: string; id: string } | null = null;

/**
 * The terms the signup page asks a visitor to accept, sent with E5 as `terms_version` and kept on the
 * shop's signup record. A Jalali year and month: bump it in the same commit that changes `/terms`.
 */
export const termsVersion = "1405-09";
