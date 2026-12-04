import { getTranslations } from "next-intl/server";

import { anchorHref } from "#/lib/anchors";

import { type ButtonSize, ButtonLink } from "./button";

/** Which CTA the visitor clicked; P5's lead form records it (`ref`), P9 forwards it to `/signup`. */
export type StartRef = "header" | "hero" | "final" | "menu";

interface StartLinkProps {
    /** Where the CTA sits, for the lead's `source_ref`. */
    from: StartRef;
    size?: ButtonSize;
    className?: string;
}

/**
 * Every «شروع رایگان» on the page. Phase 1 (P1–P8) it jumps to the lead form at `#start`, which P5's
 * dialog island upgrades into a `<dialog>`; once `NEXT_PUBLIC_SIGNUP_OPEN=true` (P9) it becomes
 * `routes.signup` with `?ref=`. One component, so the flip is one change.
 */
export async function StartLink({ from, size = "lg", className }: StartLinkProps) {
    const t = await getTranslations("nav");
    /** TODO(P9): `signupOpen ? routes.signup.generate({}, { ref: from }) : …` once the signup page exists. */
    return (
        <ButtonLink href={anchorHref("start")} data-ref={from} size={size} className={className}>
            {t("start")}
        </ButtonLink>
    );
}
