import { toPersianDigits } from "@raayti/shared/digits";
import { getTranslations } from "next-intl/server";

import { Sparkles } from "#/icons";

import { SignupWelcomeSignOut } from "./signup-welcome-sign-out";

/**
 * The first dashboard view after self-serve signup (`/dashboard?welcome=1`, set by the signup
 * handoff). Names the shop and the masked number it was created with, so a person who was handed a
 * sign-in link to somebody else's new shop (login CSRF, bounded by the 120-second one-time code)
 * notices whose shop they are in. Server-rendered; it goes away with the query string.
 */
export async function SignupWelcomeBanner({ shop, phone, locale }: { shop: string; phone: string | null; locale: string }) {
    const t = await getTranslations("Dashboard.welcome");
    const shownPhone = phone === null ? null : `⁦${locale === "fa" ? toPersianDigits(phone) : phone}⁩`;
    return (
        <div className="mb-4 flex items-start gap-3 rounded-lg bg-success-subtle px-4 py-3 text-ui">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <div className="flex flex-col gap-0.5">
                <p className="font-medium text-foreground">{t("title", { shop })}</p>
                <p className="text-muted-foreground">
                    {shownPhone === null ? t("bodyNoPhone") : t("body", { phone: shownPhone })}
                </p>
                <SignupWelcomeSignOut label={t("signOut")} />
            </div>
        </div>
    );
}
