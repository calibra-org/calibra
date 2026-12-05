import { getTranslations } from "next-intl/server";

import type { LeadRef } from "#/components/lead/lead-state";
import { homeAnchorHref } from "#/lib/anchors";

import { type ButtonSize, ButtonLink } from "./button";

/** Which CTA the visitor clicked; the lead form records it (`ref`), P9 forwards it to `/signup`. */
export type StartRef = Extract<LeadRef, "header" | "hero" | "final" | "menu" | "contact" | "notFound">;

interface StartLinkProps {
    /** Where the CTA sits, for the lead's `source_ref`. */
    from: StartRef;
    size?: ButtonSize;
    className?: string;
}

/**
 * Every «شروع رایگان» on the site. Phase 1 (P1–P8) it links to the home page's lead form at
 * `/#start` (a same-document jump on `/`), and the dialog island (`lead-dialog.tsx`) catches the
 * click through `data-ref` and opens the form in a `<dialog>` instead; once `NEXT_PUBLIC_SIGNUP_OPEN=true` (P9) it becomes
 * `routes.signup` with `?ref=`. One component, so the flip is one change.
 */
export async function StartLink({ from, size = "lg", className }: StartLinkProps) {
    const t = await getTranslations("nav");
    /** TODO(P9): `signupOpen ? routes.signup.generate({}, { ref: from }) : …` once the signup page exists. */
    return (
        <ButtonLink href={homeAnchorHref("start")} data-ref={from} size={size} className={className}>
            {t("start")}
        </ButtonLink>
    );
}
