import { getTranslations } from "next-intl/server";

import type { LeadRef } from "#/components/lead/lead-state";
import { homeAnchorHref } from "#/lib/anchors";
import { routes } from "#/lib/routes";
import { signupOpen } from "#/lib/site";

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
 * Every «شروع رایگان» on the site. While signup is closed it links to the home page's lead form at
 * `/#start` (a same-document jump on `/`), and the dialog island (`lead-dialog.tsx`) catches the
 * click through `data-ref` and opens the form in a `<dialog>` instead. With
 * `NEXT_PUBLIC_SIGNUP_OPEN=true` (P9) it is a plain link to `/signup?ref=<cta>`, and the layout
 * mounts no dialog. One component, so the flip is one build argument.
 */
export async function StartLink({ from, size = "lg", className }: StartLinkProps) {
    const t = await getTranslations("nav");
    const href = signupOpen ? routes.signup.generate(undefined, { ref: from }) : homeAnchorHref("start");
    return (
        <ButtonLink href={href} data-ref={from} size={size} className={className}>
            {t("start")}
        </ButtonLink>
    );
}
