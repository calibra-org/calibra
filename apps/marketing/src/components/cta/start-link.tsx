import { getTranslations } from "next-intl/server";

import { routes } from "#/lib/routes";
import type { SignupRef } from "#/lib/signup/flow";

import { type ButtonSize, ButtonLink } from "./button";

interface StartLinkProps {
    /** Where the CTA sits: `/signup` carries it as `?ref=` and the new shop's signup record keeps it. */
    from: SignupRef;
    size?: ButtonSize;
    className?: string;
}

/** Every «شروع رایگان» button on the site: a plain link to the sign-up. */
export async function StartLink({ from, size = "lg", className }: StartLinkProps) {
    const t = await getTranslations("nav");
    return (
        <ButtonLink href={routes.signup.generate(undefined, { ref: from })} data-ref={from} size={size} className={className}>
            {t("start")}
        </ButtonLink>
    );
}
